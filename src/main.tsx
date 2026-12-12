import ReactDOM from "react-dom/client";
import "@fontsource-variable/inter";
import "./styles.css";
import "./app.css";
import "./shell.css";
import App from "./App";
ReactDOM.createRoot(document.getElementById("root")!).render(<App />);
if ("serviceWorker" in navigator && import.meta.env.PROD) {
  window.addEventListener("load", () => {
    navigator.serviceWorker
      .register(`${import.meta.env.BASE_URL}sw.js`)
      .catch(() => {
        window.dispatchEvent(new Event("offline-cache-error"));
      });
  });
}
