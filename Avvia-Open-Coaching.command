#!/bin/zsh
# Avvio di Open Coaching 2 dal Finder. Il server accetta solo connessioni dal Mac.
set -eu
export PATH="/opt/homebrew/bin:/usr/local/bin:$PATH"
cd "${0:A:h}"
url='http://127.0.0.1:4182/'

if [[ ! -r dist/client/index.html ]]; then
  print -u2 'Manca la build di Open Coaching 2. Tieni questo file nella cartella del progetto e verifica dist/client.'
  exit 1
fi

if /usr/bin/curl -fs --noproxy '*' --max-time 2 "$url" | /usr/bin/cmp -s - dist/client/index.html; then
  print 'Open Coaching 2 è già in esecuzione. Riapro la pagina.'
  exec /usr/bin/open "$url"
fi

print "Open Coaching 2  ·  $url"
print 'Lascia aperta questa finestra. Per fermare il server premi Ctrl+C.'
if [[ -f node_modules/vite/bin/vite.js ]] && command -v node >/dev/null; then
  exec node node_modules/vite/bin/vite.js preview --host 127.0.0.1 --port 4182 --strictPort --open
fi

# Anche una copia estratta senza node_modules può servire la build con Python 3.
exec python3 - <<'PY'
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
import subprocess

handler = partial(SimpleHTTPRequestHandler, directory="dist/client")
try:
    server = ThreadingHTTPServer(("127.0.0.1", 4182), handler)
except OSError as error:
    raise SystemExit(f"Impossibile aprire la porta 4182. {error}")
with server:
    subprocess.run(["/usr/bin/open", "http://127.0.0.1:4182/"], check=False)
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        pass
PY
