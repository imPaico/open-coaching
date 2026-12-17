import { useState } from "react";
import {
  CalendarDays,
  CreditCard,
  DatabaseBackup,
  Dumbbell,
  PanelLeftClose,
  PanelLeftOpen,
  Settings2,
  ShieldCheck,
  UsersRound,
} from "lucide-react";
import { Button } from "@/components/ui/button";

const sections = [
  { label: "Clienti", icon: UsersRound },
  { label: "Calendario", icon: CalendarDays },
  { label: "Esercizi", icon: Dumbbell },
  { label: "Abbonamenti", icon: CreditCard },
  { label: "Backup", icon: DatabaseBackup },
  { label: "Impostazioni", icon: Settings2 },
] as const;

export type Screen = (typeof sections)[number]["label"];

export function Navigation({
  screen,
  busy,
  cache,
  editing,
  onNavigate,
}: {
  screen: Screen;
  busy: boolean;
  cache: "local" | "preparing" | "ready";
  editing: boolean;
  onNavigate: (screen: Screen) => void;
}) {
  // The grid needs more room. Keep its menu preference separate from the directory.
  const [compact, setCompact] = useState(false);
  const [editorCompact, setEditorCompact] = useState(true);
  const collapsed = editing ? editorCompact : compact;
  const toggleLabel = collapsed ? "Espandi menu" : "Riduci menu";
  const ToggleIcon = collapsed ? PanelLeftOpen : PanelLeftClose;
  const status =
    cache === "ready"
      ? "Pronto anche offline"
      : cache === "preparing"
        ? "Preparazione cache…"
        : "Dati sul dispositivo";
  return (
    <aside
      className="navigation"
      aria-label="Navigazione principale"
      data-compact={collapsed}
    >
      <div className="navigation-inner">
        <div className="brand">
          <img
            src={import.meta.env.BASE_URL + "open-coaching.svg"}
            width="40"
            height="40"
            alt="Open Coaching"
          />
          <span aria-hidden="true">
            Open <b>Coaching</b>
          </span>
        </div>
        <nav id="sections" aria-label="Sezioni">
          {sections.map(({ label, icon: Icon }) => (
            <Button
              key={label}
              variant="ghost"
              aria-label={label}
              title={label}
              aria-current={screen === label ? "page" : undefined}
              disabled={busy}
              onClick={() => onNavigate(label)}
            >
              <Icon aria-hidden="true" />
              <span>{label}</span>
            </Button>
          ))}
        </nav>
        <Button
          className="menu-toggle"
          variant="ghost"
          aria-controls="sections"
          aria-label={toggleLabel}
          title={toggleLabel}
          aria-expanded={!collapsed}
          onClick={() =>
            editing ? setEditorCompact(!editorCompact) : setCompact(!compact)
          }
        >
          <ToggleIcon aria-hidden="true" />
          <span>{toggleLabel}</span>
        </Button>
        <div
          className="local-status"
          title={status}
          data-ready={cache === "ready"}
        >
          <ShieldCheck size={18} aria-hidden="true" />
          <span>{status}</span>
        </div>
      </div>
    </aside>
  );
}
