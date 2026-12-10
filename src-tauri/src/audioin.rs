//! Entrada de áudio direto pelo Windows (WASAPI, via cpal), para o Decodificador de CW.
//! Lista as placas com o mesmo nome do Painel de Som e manda o áudio (mono, f32) para a
//! tela por um canal binário. Não depende da permissão de microfone do navegador interno.

use cpal::traits::{DeviceTrait, HostTrait, StreamTrait};
use serde::Serialize;
use std::sync::mpsc;
use std::sync::Mutex;
use std::thread::JoinHandle;
use tauri::ipc::{Channel, InvokeResponseBody};
use tauri::State;

/// Nome do aparelho como aparece no Painel de Som do Windows.
fn dev_name(d: &cpal::Device) -> Option<String> {
    d.description().ok().map(|x| x.name().to_string())
}

#[derive(Serialize)]
pub struct AudioDev {
    name: String,
    default: bool,
}

struct Running {
    stop: mpsc::Sender<()>,
    join: Option<JoinHandle<()>>,
}

#[derive(Default)]
pub struct AudioManager(Mutex<Option<Running>>);

/// Placas de som de entrada (gravação). Roda numa thread própria por causa do COM do Windows.
#[tauri::command]
pub fn audio_inputs() -> Result<Vec<AudioDev>, String> {
    std::thread::spawn(|| -> Result<Vec<AudioDev>, String> {
        let host = cpal::default_host();
        let def = host.default_input_device().and_then(|d| dev_name(&d)).unwrap_or_default();
        let mut out = Vec::new();
        for d in host.input_devices().map_err(|e| e.to_string())? {
            if let Some(name) = dev_name(&d) {
                out.push(AudioDev { default: name == def, name });
            }
        }
        Ok(out)
    })
    .join()
    .map_err(|_| "falha ao listar as placas de som".to_string())?
}

fn find_device(name: &str) -> Result<cpal::Device, String> {
    let host = cpal::default_host();
    if name.is_empty() {
        return host.default_input_device().ok_or_else(|| "o Windows não tem placa de som de entrada padrão".to_string());
    }
    for d in host.input_devices().map_err(|e| e.to_string())? {
        if dev_name(&d).as_deref() == Some(name) {
            return Ok(d);
        }
    }
    Err(format!("placa de som \"{name}\" não encontrada (está ligada?)"))
}

/// Junta as amostras (só o 1º canal) e manda em blocos de 2048.
struct Sink<F: FnMut(Vec<u8>)> {
    send: F,
    channels: usize,
    buf: Vec<f32>,
}

impl<F: FnMut(Vec<u8>)> Sink<F> {
    fn push<T: Copy>(&mut self, data: &[T], conv: impl Fn(T) -> f32) {
        for frame in data.chunks(self.channels.max(1)) {
            self.buf.push(conv(frame[0]));
            if self.buf.len() >= 2048 {
                let mut bytes = Vec::with_capacity(self.buf.len() * 4);
                for s in &self.buf {
                    bytes.extend_from_slice(&s.to_le_bytes());
                }
                (self.send)(bytes);
                self.buf.clear();
            }
        }
    }
}

fn open_stream(name: &str, send: impl FnMut(Vec<u8>) + Send + 'static) -> Result<(cpal::Stream, u32), String> {
    open_device(find_device(name)?, send)
}

fn open_device(dev: cpal::Device, send: impl FnMut(Vec<u8>) + Send + 'static) -> Result<(cpal::Stream, u32), String> {
    // (a saída também serve: o WASAPI grava o que está tocando — usado no teste)
    let cfg = dev
        .default_input_config()
        .or_else(|e| dev.default_output_config().map_err(|_| e))
        .map_err(|e| format!("a placa não informou o formato: {e}"))?;
    let rate = cfg.sample_rate();
    let channels = cfg.channels() as usize;
    let mut sink = Sink { send, channels, buf: Vec::with_capacity(4096) };
    let err = |e: cpal::Error| eprintln!("áudio: {e}");
    let sc: cpal::StreamConfig = cfg.config();
    let stream = match cfg.sample_format() {
        cpal::SampleFormat::F32 => dev.build_input_stream(sc.clone(), move |d: &[f32], _: &_| sink.push(d, |x| x), err, None),
        cpal::SampleFormat::I16 => dev.build_input_stream(sc.clone(), move |d: &[i16], _: &_| sink.push(d, |x| x as f32 / 32768.0), err, None),
        cpal::SampleFormat::U16 => dev.build_input_stream(sc.clone(), move |d: &[u16], _: &_| sink.push(d, |x| (x as f32 - 32768.0) / 32768.0), err, None),
        cpal::SampleFormat::I32 => dev.build_input_stream(sc.clone(), move |d: &[i32], _: &_| sink.push(d, |x| x as f32 / 2147483648.0), err, None),
        f => return Err(format!("formato de áudio não suportado: {f:?}")),
    }
    .map_err(|e| format!("não consegui abrir a placa de som: {e}"))?;
    stream.play().map_err(|e| format!("não consegui iniciar a placa de som: {e}"))?;
    Ok((stream, rate))
}

fn stop_running(mgr: &AudioManager) {
    if let Some(mut r) = mgr.0.lock().unwrap().take() {
        let _ = r.stop.send(());
        if let Some(j) = r.join.take() {
            let _ = j.join();
        }
    }
}

/// Começa a ouvir a placa `name` ('' = padrão do Windows). Devolve a taxa de amostragem.
#[tauri::command]
pub fn audio_start(mgr: State<AudioManager>, name: String, on_data: Channel<InvokeResponseBody>) -> Result<u32, String> {
    stop_running(&mgr);
    let (ready_tx, ready_rx) = mpsc::channel::<Result<u32, String>>();
    let (stop_tx, stop_rx) = mpsc::channel::<()>();
    // o stream do Windows não pode trocar de thread: fica vivo nesta até mandarem parar
    let join = std::thread::spawn(move || match open_stream(&name, move |b| {
        let _ = on_data.send(InvokeResponseBody::Raw(b));
    }) {
        Ok((stream, rate)) => {
            let _ = ready_tx.send(Ok(rate));
            let _ = stop_rx.recv();
            drop(stream);
        }
        Err(e) => {
            let _ = ready_tx.send(Err(e));
        }
    });
    match ready_rx.recv().map_err(|_| "a captura de áudio parou ao abrir".to_string())? {
        Ok(rate) => {
            *mgr.0.lock().unwrap() = Some(Running { stop: stop_tx, join: Some(join) });
            Ok(rate)
        }
        Err(e) => {
            let _ = join.join();
            Err(e)
        }
    }
}

#[tauri::command]
pub fn audio_stop(mgr: State<AudioManager>) {
    stop_running(&mgr);
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::sync::atomic::{AtomicUsize, Ordering};
    use std::sync::Arc;

    /// Lista as placas deste PC e ouve a padrão por 1 s (rodar com --nocapture para ver).
    #[test]
    #[ignore = "usa a placa de som deste PC: cargo test --lib audioin -- --ignored --nocapture"]
    fn lista_e_ouve() {
        eprintln!("inicio");
        let devs = audio_inputs().expect("listar");
        eprintln!("listou {}", devs.len());
        for d in &devs {
            eprintln!("entrada: {}{}", d.name, if d.default { " (padrão)" } else { "" });
        }
        let n = Arc::new(AtomicUsize::new(0));
        let n2 = n.clone();
        let name = devs.first().map(|d| d.name.clone());
        let h = std::thread::spawn(move || {
            let res = match name {
                Some(name) => open_stream(&name, move |b| {
                    n2.fetch_add(b.len() / 4, Ordering::Relaxed);
                }),
                None => {
                    // PC sem entrada: grava a saída (loopback do WASAPI) só para testar o caminho
                    let dev = cpal::default_host().default_output_device().expect("sem saída também");
                    eprintln!("sem entrada; testando com a saída {}", dev_name(&dev).unwrap_or_default());
                    open_device(dev, move |b| {
                        n2.fetch_add(b.len() / 4, Ordering::Relaxed);
                    })
                }
            };
            eprintln!("aberto: {:?}", res.as_ref().map(|r| r.1));
            let (stream, rate) = res.expect("abrir");
            eprintln!("tocando");
            std::thread::sleep(std::time::Duration::from_millis(1000));
            eprintln!("parando");
            drop(stream);
            eprintln!("parado");
            rate
        });
        let rate = h.join().unwrap();
        eprintln!("taxa {rate} Hz, amostras em 1 s: {}", n.load(Ordering::Relaxed));
        assert!(n.load(Ordering::Relaxed) > rate as usize / 2);
    }
}
