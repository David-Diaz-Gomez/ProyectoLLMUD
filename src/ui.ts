import { presentIntroduction } from "./Introduccion";

// Interacciones simples de UI que no dependen del estado del recorder/IA:
// abrir/cerrar el modal de ayuda y reiniciar el chat.

function borrarTextArea(): void {
  const messageLabel = document.getElementById("messageLabel");
  if (messageLabel) messageLabel.innerHTML = "";
  window.dispatchEvent(new CustomEvent("recorder:clear"));
}

document.addEventListener("DOMContentLoaded", () => {
  const infoButton = document.getElementById("infoButton");
  const infoModal = document.getElementById("infoModal");
  const closeModal = document.getElementById("closeModal");
  const clearBtn = document.getElementById("clearBtn");
  const newEl = document.getElementById("new");
  let modalVisible = false;

  if (infoButton && infoModal) {
    infoButton.addEventListener("click", () => {
      modalVisible = !modalVisible;
      infoModal.style.bottom = modalVisible ? "0" : "-100vh";
    });
  }

  if (closeModal && infoModal) {
    closeModal.addEventListener("click", () => {
      modalVisible = false;
      infoModal.style.bottom = "-100vh";
    });
  }

  if (clearBtn) {
    clearBtn.addEventListener("click", borrarTextArea);
  }

  if (newEl) {
    newEl.addEventListener("click", () => {
      window.location.reload();
    });
  }

  const entryScreen = document.getElementById("entryScreen");
  const startChatBtn = document.getElementById("startChatBtn");
  if (entryScreen && startChatBtn) {
    startChatBtn.addEventListener("click", () => {
      entryScreen.style.display = "none";
      presentIntroduction();
    });
  }
});
