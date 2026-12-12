import type { Ref } from "react";
import { Avatar, DropdownMenu } from "radix-ui";
import { ArrowLeft, MoreHorizontal, Pencil } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import type { Client } from "./intensity";

export function clientInitials(name: string) {
  const words = name.trim().split(/\s+/);
  const initials =
    (Array.from(words[0])[0] ?? "") +
    (words.length > 1 ? (Array.from(words[words.length - 1])[0] ?? "") : "");
  return initials.toLocaleUpperCase("it-IT");
}

export function ClientProfileHeader({
  client,
  disabled,
  onBack,
  onEdit,
  onArchive,
  editRef,
  menuRef,
}: {
  client: Client;
  disabled: boolean;
  onBack: () => void;
  onEdit: () => void;
  onArchive: () => void;
  editRef: Ref<HTMLButtonElement>;
  menuRef: Ref<HTMLButtonElement>;
}) {
  return (
    <header className="client-profile-header">
      <Button
        className="client-profile-back"
        variant="ghost"
        disabled={disabled}
        onClick={onBack}
      >
        <ArrowLeft data-icon="inline-start" aria-hidden="true" />
        Tutti i clienti
      </Button>
      <div className="client-profile-row">
        <div className="client-profile-identity">
          <Avatar.Root className="client-profile-avatar" aria-hidden="true">
            <Avatar.Fallback>{clientInitials(client.name)}</Avatar.Fallback>
          </Avatar.Root>
          <div className="client-profile-details">
            <div className="client-profile-name">
              <h1>{client.name}</h1>
              <Badge data-archived={client.archived}>
                {client.archived ? "Archiviato" : "Attivo"}
              </Badge>
            </div>
            {client.email && (
              <p className="client-profile-email">{client.email}</p>
            )}
          </div>
        </div>
        <div className="client-profile-actions">
          <Button
            ref={editRef}
            variant="outline"
            disabled={disabled}
            onClick={onEdit}
          >
            <Pencil aria-hidden="true" />
            Modifica profilo
          </Button>
          <DropdownMenu.Root>
            <DropdownMenu.Trigger asChild>
              <Button
                ref={menuRef}
                variant="outline"
                size="icon"
                disabled={disabled}
                aria-label="Azioni cliente"
              >
                <MoreHorizontal aria-hidden="true" />
              </Button>
            </DropdownMenu.Trigger>
            <DropdownMenu.Portal>
              <DropdownMenu.Content
                className="client-market-menu"
                align="end"
                sideOffset={4}
              >
                <DropdownMenu.Group>
                  <DropdownMenu.Item disabled={disabled} onSelect={onArchive}>
                    {client.archived ? "Riattiva cliente" : "Archivia cliente"}
                  </DropdownMenu.Item>
                </DropdownMenu.Group>
              </DropdownMenu.Content>
            </DropdownMenu.Portal>
          </DropdownMenu.Root>
        </div>
      </div>
    </header>
  );
}
