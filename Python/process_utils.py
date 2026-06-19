import os
import subprocess
import sys
import threading
import http.server
import socketserver


def get_current_dir():
    if getattr(sys, "frozen", False):
        return os.path.dirname(sys.executable)
    return os.path.dirname(os.path.abspath(__file__))


def resolve_project_dir(current_dir):
    if os.path.exists(os.path.join(current_dir, "package.json")):
        return current_dir
    return os.path.abspath(os.path.join(current_dir, ".."))


def get_npm_command():
    return "npm.cmd" if os.name == "nt" else "npm"


def start_dev_server(project_dir):
    return subprocess.Popen(
        [get_npm_command(), "run", "dev"],
        cwd=project_dir,
        stdout=subprocess.PIPE,
        stderr=subprocess.STDOUT,
        text=True,
    )


def start_config_server(project_dir, current_dir):
    """Lanza el servidor Flask que sirve/persiste configIA.json (puerto 5002).
    Importante: NO se pipea stdout/stderr. Si lo hacemos y nadie los lee, el
    buffer (~64KB en Windows/Linux) se llena con los access logs de Werkzeug
    y Flask se bloquea al siguiente write. Resultado: el server "muere" sin
    crashear visiblemente y el health check del front empieza a fallar."""
    if getattr(sys, "frozen", False):
        return subprocess.Popen(
            [sys.executable, "run_config"],
            stdout=subprocess.DEVNULL,
            stderr=subprocess.DEVNULL,
        )
    else:
        python_exec = sys.executable
        config_script = os.path.join(project_dir, "Python", "config_server.py")
        if not os.path.exists(config_script):
            config_script = os.path.join(current_dir, "config_server.py")
        return subprocess.Popen(
            [python_exec, config_script],
            cwd=project_dir,
            stdout=subprocess.DEVNULL,
            stderr=subprocess.DEVNULL,
        )


def start_stt_server(project_dir, current_dir):
    if getattr(sys, "frozen", False):
        return subprocess.Popen([sys.executable, "run_stt"])
    else:
        python_exec = sys.executable
        stt_script = os.path.join(project_dir, "Python", "stt_server.py")
        if not os.path.exists(stt_script):
            stt_script = os.path.join(current_dir, "stt_server.py")
        return subprocess.Popen([python_exec, stt_script], cwd=project_dir)


def start_tts_server(project_dir, current_dir):
    if getattr(sys, "frozen", False):
        return subprocess.Popen([sys.executable, "run_tts"])
    else:
        python_exec = sys.executable
        tts_script = os.path.join(project_dir, "Python", "tts_server.py")
        if not os.path.exists(tts_script):
            tts_script = os.path.join(current_dir, "tts_server.py")
        return subprocess.Popen([python_exec, tts_script], cwd=project_dir)


def detect_cuda_device(llama_exec_path, creationflags):
    """Detects the first available CUDA device name (e.g. CUDA0) by invoking
    `llama-server --list-devices`. Falls back to 'CUDA0' if detection fails."""
    env_override = os.environ.get("LLAMA_ARG_DEVICE")
    if env_override:
        return env_override
    try:
        proc = subprocess.run(
            [llama_exec_path, "--list-devices"],
            stdout=subprocess.PIPE,
            stderr=subprocess.DEVNULL,
            text=True,
            timeout=15,
            creationflags=creationflags,
        )
        for line in proc.stdout.splitlines():
            stripped = line.strip()
            if stripped.startswith("CUDA") and ":" in stripped:
                return stripped.split(":", 1)[0].strip()
    except Exception:
        pass
    return "CUDA0"


def start_llm_server(project_dir):
    llm_dir = get_resource_path("LLM")
    llama_exec = "llama-server.exe" if os.name == "nt" else "llama-server"
    llama_exec_path = os.path.join(llm_dir, llama_exec)
    creationflags = subprocess.CREATE_NO_WINDOW if os.name == "nt" else 0
    device = detect_cuda_device(llama_exec_path, creationflags)
    # Restaurado a origin/master exacto: --flash-attn on, --reasoning off, -c 24096.
    # Su versión de llama.cpp requiere "on" como argumento explícito de --flash-attn;
    # sin él el servidor imprime "unknown argument" y cierra sin levantar el puerto.
    cmd = [
        llama_exec_path,
        "-m", os.path.join("Qwen3.5-4B", "Qwen3.5-4B-Q4_K_M.gguf"),
        "--port", "8080",
        "-ngl", "99",
        "-c", "24096",
        "--flash-attn", "on",
        "--reasoning", "off",
        "-b", "256",
        "--device", device,
    ]
    return subprocess.Popen(cmd, cwd=llm_dir, creationflags=creationflags)


def start_embedding_server(project_dir):
    llm_dir = get_resource_path("LLM")
    llama_exec = "llama-server.exe" if os.name == "nt" else "llama-server"
    llama_exec_path = os.path.join(llm_dir, llama_exec)
    # Restaurado a origin/master: "--flash-attn on" es la sintaxis que acepta
    # esta versión de llama.cpp. Añadir "--pooling mean" rompía el arranque
    # porque la versión instalada no reconoce ese flag → puerto 8082 vacío.
    cmd = [
        llama_exec_path,
        "-m", os.path.join("nomic", "nomic-embed-text-v2-moe.Q4_K_M.gguf"),
        "--port", "8082",
        "--embedding",
        "-ngl", "99",
        "--flash-attn", "on"
    ]
    creationflags = subprocess.CREATE_NO_WINDOW if os.name == "nt" else 0
    return subprocess.Popen(cmd, cwd=llm_dir, creationflags=creationflags)


def is_running(process):
    if process is None:
        return False
    if isinstance(process, threading.Thread):
        return process.is_alive()
    return process.poll() is None


def stop_process_tree(process):
    if not process:
        return
    if isinstance(process, threading.Thread):
        # We can't trivially kill a thread, we'll let daemon threads die with the main process.
        return
    if os.name == "nt":
        subprocess.run(
            ["taskkill", "/F", "/T", "/PID", str(process.pid)],
            stdout=subprocess.DEVNULL,
            stderr=subprocess.DEVNULL,
        )
    else:
        process.terminate()


def get_resource_path(relative_path):
    """ Obtiene la ruta absoluta, compatible con el modo desarrollo y PyInstaller """
    try:
        # PyInstaller _MEIPASS
        base_path = sys._MEIPASS
    except Exception:
        # Si ejecutamos desde Python/Ejecutable.py
        if os.path.basename(os.path.abspath(".")) == "Python":
            base_path = os.path.abspath("..")
        else:
            base_path = os.path.abspath(".")

    return os.path.join(base_path, relative_path)


def start_frontend_server_thread():
    """ Sirve la carpeta 'dist' mediante un proceso separado (idéntico a python -m http.server) """
    PORT = "3333"
    dist_path = get_resource_path("dist")
    
    if not os.path.exists(dist_path):
        print(f"[ERROR] No se encuentra la ruta: {dist_path}")
    
    creationflags = subprocess.CREATE_NO_WINDOW if os.name == "nt" else 0

    if getattr(sys, "frozen", False):
        return subprocess.Popen(
            [sys.executable, "run_frontend", dist_path, PORT],
            creationflags=creationflags,
            stdout=subprocess.PIPE,
            stderr=subprocess.STDOUT,
            text=True,
        )
    else:
        python_exec = sys.executable
        return subprocess.Popen(
            [python_exec, "-m", "http.server", PORT, "-d", dist_path],
            creationflags=creationflags,
            stdout=subprocess.PIPE,
            stderr=subprocess.STDOUT,
            text=True,
        )
