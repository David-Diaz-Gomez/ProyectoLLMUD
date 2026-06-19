import tkinter as tk
from tkinter import messagebox
import webbrowser
import threading
import requests

from process_utils import (
    get_current_dir,
    resolve_project_dir,
    start_dev_server,
    start_config_server,
    start_stt_server,
    start_tts_server,
    start_llm_server,
    start_embedding_server,
    start_frontend_server_thread,
    is_running,
    stop_process_tree,
)

# True = desarrollo (Vite), False = produccion (dist estatico)
DEV_MODE = False

DEV_FRONTEND_URL = "http://localhost:5173"
PROD_FRONTEND_URL = "http://localhost:3333"
CONFIG_PAGE_PATH = "/config.html"

class ControlPanel:
    def __init__(self, root):
        self.root = root
        self.root.title("Panel de control Caldas")
        self.root.geometry("400x480")
        self.root.configure(bg="#ffffff")
        self.process = None
        self.stt_process = None
        self.tts_process = None
        self.llm_process = None
        self.embedding_process = None
        self.config_process = None
        self.console_visible = False
        self.root.protocol("WM_DELETE_WINDOW", self.on_close)

        # Fuentes y colores
        font_title = ("Segoe UI", 16, "bold")
        font_btn = ("Segoe UI", 10, "bold")
        font_status = ("Segoe UI", 12, "bold")
        bg_color = "#ffffff"
        fg_color = "#000000"

        # Estética básica
        tk.Label(root, text="Gestor de Servidor Local", font=font_title, bg=bg_color, fg=fg_color).pack(pady=15)

        # Indicador de estado
        self.lbl_status = tk.Label(root, text="⚫ Estado: Detenido", font=font_status, bg=bg_color, fg="#ff5555")
        self.lbl_status.pack(pady=5)

        # Frame para botones
        btn_frame = tk.Frame(root, bg=bg_color)
        btn_frame.pack(pady=10)

        # Botón Iniciar
        self.btn_start = tk.Button(btn_frame, text="🚀 Iniciar Caldas", command=self.start_node, 
                                   bg="#50fa7b", fg="#282a36", activebackground="#5af78e", width=25, height=2, font=font_btn, relief="flat", cursor="hand2")
        self.btn_start.pack(pady=5)

        # Botón Detener
        self.btn_stop = tk.Button(btn_frame, text="🛑 Detener Caldas", command=self.stop_node, 
                                  bg="#ff5555", fg="white", disabledforeground="white", activebackground="#ff6e6e", width=25, height=2, state=tk.DISABLED, font=font_btn, relief="flat", cursor="hand2")
        self.btn_stop.pack(pady=5)
        
        # Botón Abrir Navegador
        self.btn_web = tk.Button(btn_frame, text="🌐 Abrir Navegador", command=self.open_browser,
                                 bg="#8be9fd", fg="#282a36", activebackground="#9aedfe", width=25, height=2, font=font_btn, relief="flat", cursor="hand2")
        self.btn_web.pack(pady=5)

        # Botón Borrar datos de usuarios
        self.btn_clear_users = tk.Button(btn_frame, text="🗑 Borrar datos de usuarios", command=self.clear_usuarios,
                                          bg="#ffb86c", fg="#282a36", activebackground="#ffc98c", width=25, height=2, font=font_btn, relief="flat", cursor="hand2")
        self.btn_clear_users.pack(pady=5)

        # Botón Configuración IA
        self.btn_config = tk.Button(btn_frame, text="⚙ Configuración de IA", command=self.open_config_page,
                                    bg="#bd93f9", fg="#282a36", activebackground="#caa9ff", width=25, height=2,
                                    state=tk.DISABLED, disabledforeground="#888888", font=font_btn, relief="flat", cursor="hand2")
        self.btn_config.pack(pady=5)

        # Botón Consola
        self.btn_console = tk.Button(root, text="👁 Mostrar Consola", command=self.toggle_console,
                                     bg="#6272a4", fg="white", activebackground="#7486c4", width=20, font=("Segoe UI", 9), relief="flat", cursor="hand2")
        self.btn_console.pack(pady=5)

        # Consola (Text widget)
        self.console_text = tk.Text(root, bg="#1e1e1e", fg="#00ff00", font=("Consolas", 9), height=15)
        self.console_text.insert(tk.END, "Esperando inicio del servidor...\n")
        self.console_text.config(state=tk.DISABLED)

    def start_node(self):
        if is_running(self.process):
            return

        try:
            current_dir = get_current_dir()
            project_dir = resolve_project_dir(current_dir)

            if DEV_MODE:
                self.process = start_dev_server(project_dir)
                self.write_console("[SISTEMA] Servidor Frontend (dev) iniciado...\n")
            else:
                self.process = start_frontend_server_thread()
                self.write_console("[SISTEMA] Servidor Frontend servido estáticamente...\n")
            
            # El resto sigue igual...
            self.stt_process = start_stt_server(project_dir, current_dir)
            self.tts_process = start_tts_server(project_dir, current_dir)
            self.llm_process = start_llm_server(project_dir)
            self.embedding_process = start_embedding_server(project_dir)
            self.config_process = start_config_server(project_dir, current_dir)
            self.write_console("[SISTEMA] Servidor STT local habilitado...\n")
            self.write_console("[SISTEMA] Servidor TTS local habilitado...\n")
            self.write_console("[SISTEMA] Servidor LLM (Qwen3.5-4B) habilitado...\n")
            self.write_console("[SISTEMA] Servidor Embedding (Nomic) habilitado...\n")
            self.write_console("[SISTEMA] Servidor Config IA (5002) habilitado...\n")

            self.btn_start.config(state=tk.DISABLED)
            self.btn_stop.config(state=tk.NORMAL)
            self.btn_config.config(state=tk.NORMAL)
            self.set_status("🟢 Estado: Ejecutándose", "#50fa7b")

            threading.Thread(target=self.read_console, daemon=True).start()

        except Exception as e:
            messagebox.showerror("Error", f"No se pudo iniciar: {e}")

    def stop_node(self):
        if self.process or self.stt_process or self.tts_process or self.llm_process or self.embedding_process or self.config_process:
            stop_process_tree(self.process)
            stop_process_tree(self.stt_process)
            stop_process_tree(self.tts_process)
            stop_process_tree(self.llm_process)
            stop_process_tree(self.embedding_process)
            stop_process_tree(self.config_process)
            self.process = None
            self.stt_process = None
            self.tts_process = None
            self.llm_process = None
            self.embedding_process = None
            self.config_process = None

            self.btn_start.config(state=tk.NORMAL)
            self.btn_stop.config(state=tk.DISABLED)
            self.btn_config.config(state=tk.DISABLED)
            self.set_status("⚫ Estado: Detenido", "#ff5555")
            self.write_console("\n[SISTEMA] El servidor se ha detenido.\n")

    def toggle_console(self):
        if self.console_visible:
            self.console_text.pack_forget()
            self.btn_console.config(text="👁 Mostrar Consola")
            self.root.geometry("400x480")
            self.console_visible = False
        else:
            self.console_text.pack(pady=10, padx=10, fill=tk.BOTH, expand=True)
            self.btn_console.config(text="🙈 Ocultar Consola")
            self.root.geometry("500x600")
            self.console_visible = True

    def write_console(self, text):
        self.console_text.config(state=tk.NORMAL)
        self.console_text.insert(tk.END, text)
        self.console_text.see(tk.END)
        self.console_text.config(state=tk.DISABLED)

    def read_console(self):
        process = self.process
        if process is None or process.stdout is None:
            return
        
        self.write_console("[SISTEMA] Servidor iniciando...\n")
        for line in iter(process.stdout.readline, ''):
            if not line:
                break
            if process != self.process:
                break
            self.root.after(0, self.write_console, line)

        if process.stdout:
            process.stdout.close()

    def set_status(self, text, color):
        self.lbl_status.config(text=text, fg=color)

    def on_close(self):
        self.stop_node()
        self.root.destroy()

    def open_browser(self):
        url = DEV_FRONTEND_URL if DEV_MODE else PROD_FRONTEND_URL
        webbrowser.open(url)

    def clear_usuarios(self):
        if not messagebox.askyesno("Confirmar", "¿Borrar todos los datos de usuarios guardados?"):
            return
        try:
            response = requests.delete("http://127.0.0.1:5000/api/usuarios", timeout=5)
            if response.ok:
                messagebox.showinfo("Éxito", "Los datos de usuarios se han borrado correctamente.")
            else:
                messagebox.showerror("Error", f"El servidor respondió con un error: {response.status_code}")
        except requests.RequestException as e:
            messagebox.showerror("Error", f"No se pudo conectar con el servidor STT: {e}")

    def open_config_page(self):
        """Abre la página de configuración de IA en el navegador por defecto.
        Requiere que el frontend esté sirviendo (botón habilitado tras iniciar)."""
        base = DEV_FRONTEND_URL if DEV_MODE else PROD_FRONTEND_URL
        webbrowser.open(base + CONFIG_PAGE_PATH)

if __name__ == "__main__":
    import sys
    # Interceptar llamadas a subprocesos cuando el modo es PyInstaller frozen
    if len(sys.argv) > 1:
        if sys.argv[1] == "run_frontend":
            import http.server
            import socketserver
            import os
            
            dist_path = sys.argv[2]
            port = int(sys.argv[3])
            os.chdir(dist_path)
            
            class Handler(http.server.SimpleHTTPRequestHandler):
                extensions_map = http.server.SimpleHTTPRequestHandler.extensions_map.copy()
                extensions_map.update({
                    '.js': 'application/javascript',
                    '.mjs': 'application/javascript',
                    '.css': 'text/css'
                })
            
            class ReusableTCPServer(socketserver.TCPServer):
                allow_reuse_address = True
                
            with ReusableTCPServer(("", port), Handler) as httpd:
                httpd.serve_forever()
            sys.exit(0)
            
        elif sys.argv[1] == "run_stt":
            from stt_server import app
            app.run(host='127.0.0.1', port=5000, debug=False, use_reloader=False)
            sys.exit(0)
        elif sys.argv[1] == "run_tts":
            from tts_server import app
            app.run(host='127.0.0.1', port=5001, debug=False, use_reloader=False)
            sys.exit(0)
        elif sys.argv[1] == "run_config":
            from config_server import app
            app.run(host='127.0.0.1', port=5002, debug=False, use_reloader=False)
            sys.exit(0)

    root = tk.Tk()
    app = ControlPanel(root)
    root.mainloop()