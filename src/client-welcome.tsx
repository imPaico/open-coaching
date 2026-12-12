import {
  ArrowRight,
  DatabaseBackup,
  Dumbbell,
  Layers3,
  Plus,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import type { Screen } from "./navigation";

export function ClientWelcome({
  count,
  onAdd,
  onNavigate,
}: {
  count: number;
  onAdd: () => void;
  onNavigate: (screen: Screen) => void;
}) {
  const shortcuts = [
    {
      screen: "Esercizi",
      icon: Dumbbell,
      name: "Catalogo esercizi",
      text: count + " esercizi disponibili",
    },
    {
      screen: "Abbonamenti",
      icon: Layers3,
      name: "Piani di abbonamento",
      text: "Imposta prezzi e durata",
    },
    {
      screen: "Backup",
      icon: DatabaseBackup,
      name: "Importa un backup",
      text: "Ripristina un archivio locale",
    },
  ] as const;
  return (
    <div className="welcome">
      <section className="welcome-start" aria-labelledby="welcome-title">
        <div className="welcome-copy">
          <h2 id="welcome-title">
            Inizia dal tuo
            <br />
            <em>primo cliente.</em>
          </h2>
          <p>
            Crea un profilo per pianificare gli allenamenti e seguire i
            progressi nel tempo.
          </p>
          <Button id="first-client" onClick={onAdd}>
            <Plus data-icon="inline-start" aria-hidden="true" />
            Aggiungi cliente
          </Button>
        </div>
        <div className="welcome-art" aria-hidden="true">
          <img
            className="welcome-plates"
            src={import.meta.env.BASE_URL + "plates.svg"}
            width="740"
            height="400"
            alt=""
          />
        </div>
      </section>
      <section className="quick-links" aria-labelledby="quick-title">
        <h2 id="quick-title">Accesso rapido</h2>
        <div>
          {shortcuts.map(({ screen, name, icon: Icon, text }) => (
            <button
              type="button"
              className="quick-link"
              key={screen}
              onClick={() => onNavigate(screen)}
            >
              <span className="shortcut-icon">
                <Icon size={22} aria-hidden="true" />
              </span>
              <span>
                <strong>{name}</strong>
                <small>{text}</small>
              </span>
              <ArrowRight aria-hidden="true" size={18} />
            </button>
          ))}
        </div>
      </section>
    </div>
  );
}
