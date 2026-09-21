import { useState } from "react";
import { useUpdate } from "~/context/updateContext";
import { Button, Card, cn, Label, ProgressBar } from "@heroui/react";

export function UpdateNotification() {
  const { status, version, downloadProgress, applyUpdate } = useUpdate();

  const [dismissed, setDismissed] = useState(false);
  const [closing, setClosing] = useState(false);

  const handleClose = () => {
    setClosing(true);
    setTimeout(() => {
      setDismissed(true);
    }, 400);
  };

  if (status === "downloading")
    return (
      <>
        <Card
          key="downloading-update"
          className={cn(
            "fixed bottom-3 left-21 max-w-72 animate-fade-in-up",
            closing && "animate-fade-out-down!",
          )}
        >
          <Card.Header>
            <Card.Title>
              Descargando actualización: {downloadProgress}%
            </Card.Title>
            <Card.Description>Versión {version}</Card.Description>
          </Card.Header>
        </Card>
      </>
    );

  if (status === "downloaded" && !dismissed)
    return (
      <>
        <Card
          key="downloaded-update"
          className={cn(
            "fixed bottom-3 left-21 max-w-72 animate-fade-in-up",
            closing && "animate-fade-out-down!",
          )}
        >
          <Card.Header>
            <Card.Title>Actualización Descargada</Card.Title>
            <Card.Description>Versión {version}</Card.Description>
          </Card.Header>
          <Card.Content>
            <p className="text-sm text-surface-foreground">
              Reinicia para aplicar la actualización ahora o se hará la próxima
              vez que abras la app
            </p>
          </Card.Content>
          <Card.Footer className="gap-1">
            <Button variant="outline" size="sm" onPress={handleClose}>
              Cerrar
            </Button>
            <Button size="sm" fullWidth onPress={applyUpdate}>
              Reiniciar
            </Button>
          </Card.Footer>
        </Card>
      </>
    );

  return null;
}
