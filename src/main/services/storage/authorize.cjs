const DEVELOPMENT_ORIGIN = "http://127.0.0.1:4178";

// Exactly one explicit target is required. The returned verifier is synchronous
// and fails closed if Electron objects are destroyed, detached, or inaccessible.
// This verifies the IPC sender, not every caller of a preload bridge: a same-origin
// iframe can invoke a parent bridge and appear to originate from the main frame.
// Integration must restrict frames via CSP and trust the loaded page and its scripts.
function createStorageAuthorizer({ window, devOrigin, fileUrl } = {}) {
  if (!window || (devOrigin === undefined) === (fileUrl === undefined))
    throw new TypeError("Exactly one trusted storage page is required");
  if (devOrigin !== undefined && devOrigin !== DEVELOPMENT_ORIGIN)
    throw new TypeError("Invalid development origin");
  if (fileUrl !== undefined) {
    if (typeof fileUrl !== "string") throw new TypeError("Invalid file URL");
    let parsed;
    try { parsed = new URL(fileUrl); } catch { throw new TypeError("Invalid file URL"); }
    if (parsed.protocol !== "file:" || parsed.username || parsed.password || parsed.href !== fileUrl)
      throw new TypeError("Invalid file URL");
  }

  function allowedUrl(value) {
    if (typeof value !== "string") return false;
    if (fileUrl !== undefined) return value === fileUrl;
    let parsed;
    try { parsed = new URL(value); } catch { return false; }
    return parsed.protocol === "http:" && parsed.origin === devOrigin &&
      !parsed.username && !parsed.password;
  }

  return (event) => {
    try {
      if (window.isDestroyed() !== false) return false;
      const contents = window.webContents;
      if (!contents || contents.isDestroyed() !== false || !event || event.sender !== contents)
        return false;
      const frame = contents.mainFrame;
      if (!frame || event.senderFrame !== frame) return false;
      if (typeof frame.isDestroyed === "function" && frame.isDestroyed() !== false) return false;
      const currentUrl = contents.getURL();
      return frame.url === currentUrl && allowedUrl(currentUrl);
    } catch {
      return false;
    }
  };
}

module.exports = { createStorageAuthorizer };
