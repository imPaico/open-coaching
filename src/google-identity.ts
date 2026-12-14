export const scopes = {
  calendar: "https://www.googleapis.com/auth/calendar.app.created",
  drive: "https://www.googleapis.com/auth/drive.file",
};

type TokenResponse = {
  access_token: string;
  expires_in: number | string;
  scope: string;
  error?: string;
};
type OAuth = {
  initTokenClient(options: {
    client_id: string;
    scope: string;
    include_granted_scopes: boolean;
    prompt: "select_account";
    callback: (response: TokenResponse) => void;
    error_callback: (error: { type: string }) => void;
  }): { requestAccessToken(): void };
  revoke(
    token: string,
    callback: (result: { successful: boolean }) => void,
  ): void;
};

function identity() {
  return (window as Window & { google?: { accounts?: { oauth2?: OAuth } } })
    .google?.accounts?.oauth2;
}

const setupError =
  "Controlla l’ID client web, l’origine JavaScript autorizzata e gli utenti di prova in Google Cloud.";
const loadError =
  "Impossibile caricare Google. Verifica la connessione e gli eventuali blocchi del browser, poi riprova.";

function loadIdentity() {
  return new Promise<OAuth>((resolve, reject) => {
    const script = document.createElement("script");
    function fail() {
      clearTimeout(timer);
      script.remove();
      reject(new Error(loadError));
    }
    const timer = setTimeout(fail, 15000);
    script.async = true;
    script.src = "https://accounts.google.com/gsi/client";
    script.referrerPolicy = "strict-origin";
    script.onerror = fail;
    script.onload = () => {
      clearTimeout(timer);
      const api = identity();
      if (api) resolve(api);
      else fail();
    };
    document.head.append(script);
  });
}

export async function authorize(clientId: string) {
  const api = identity() ?? (await loadIdentity());
  // Loading GIS can outlast the browser's transient user activation.
  if (navigator.userActivation && !navigator.userActivation.isActive)
    throw new Error(
      "Google è pronto. Premi di nuovo Connetti Google per aprire il popup.",
    );
  return new Promise<TokenResponse>((resolve, reject) => {
    const timer = setTimeout(
      () => fail("Accesso scaduto. " + setupError),
      180000,
    );
    function fail(message: string) {
      clearTimeout(timer);
      reject(new Error(message));
    }
    try {
      const client = api.initTokenClient({
        client_id: clientId,
        scope: Object.values(scopes).join(" "),
        include_granted_scopes: false,
        prompt: "select_account",
        callback(response) {
          clearTimeout(timer);
          if (response.error === "access_denied")
            return fail(
              "Consenso negato. Controlla gli utenti di prova e riprova con l’account autorizzato.",
            );
          if (
            response.error ||
            !response.access_token ||
            !response.scope ||
            !Number.isFinite(Number(response.expires_in)) ||
            !(Number(response.expires_in) > 0)
          )
            return fail(setupError);
          resolve(response);
        },
        error_callback({ type }) {
          fail(
            type === "popup_failed_to_open"
              ? "Popup bloccato. Consenti i popup per questo indirizzo e riprova."
              : type === "popup_closed"
                ? "Popup chiuso. " + setupError
                : setupError,
          );
        },
      });
      client.requestAccessToken();
    } catch {
      fail(setupError);
    }
  });
}

export function revoke(token: string) {
  return new Promise<void>((resolve, reject) => {
    function fail() {
      clearTimeout(timer);
      reject(
        new Error(
          "Revoca non confermata. Riprova o gestisci le autorizzazioni dal tuo Account Google.",
        ),
      );
    }
    const timer = setTimeout(fail, 15000);
    try {
      const api = identity();
      if (!api) return fail();
      api.revoke(token, (result) => {
        clearTimeout(timer);
        if (result?.successful) resolve();
        else fail();
      });
    } catch {
      fail();
    }
  });
}
