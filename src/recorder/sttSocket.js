export function createSttSocket({ url, onPartial, onFinal, onError }) {
  let ws = null;
  let ready = false;
  let hadError = false;
  let closing = false;

  const safeOnPartial = onPartial || (() => {});
  const safeOnFinal = onFinal || (() => {});
  const safeOnError = onError || (() => {});

  function handleMessage(raw) {
    let msg;
    try {
      msg = JSON.parse(raw);
    } catch (e) {
      return;
    }

    if (msg.type === "partial") {
      safeOnPartial(msg.text || "");
      return;
    }

    if (msg.type === "final") {
      safeOnFinal(msg.text || "");
      return;
    }

    if (msg.type === "error") {
      hadError = true;
      safeOnError(msg.message || "STT error");
    }
  }

  function connect() {
    closing = false;
    hadError = false;

    try {
      ws = new WebSocket(url);
    } catch (e) {
      hadError = true;
      safeOnError("WebSocket open failed");
      return;
    }

    ws.binaryType = "arraybuffer";
    ws.onopen = () => {
      ready = true;
    };
    ws.onerror = () => {
      if (closing) {
        return;
      }
      hadError = true;
      safeOnError("WebSocket error");
    };
    ws.onclose = () => {
      ready = false;
      closing = false;
    };
    ws.onmessage = (event) => {
      handleMessage(event.data);
    };
  }

  function sendPcm(buffer) {
    if (ready && ws && ws.readyState === WebSocket.OPEN) {
      ws.send(buffer);
    }
  }

  function end() {
    if (ws && ws.readyState === WebSocket.OPEN && !hadError) {
      ws.send(JSON.stringify({ event: "end" }));
      return true;
    }
    return false;
  }

  function close() {
    if (ws) {
      closing = true;
      ws.close();
      ws = null;
    }
    ready = false;
  }

  function isReady() {
    return ready;
  }

  function hasError() {
    return hadError;
  }

  return {
    connect,
    sendPcm,
    end,
    close,
    isReady,
    hasError,
  };
}
