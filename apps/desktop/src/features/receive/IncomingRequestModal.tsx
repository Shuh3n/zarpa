import { useI18n } from "../../i18n/I18n";
import { formatBytes } from "../../lib/format";
import { Button, Modal } from "../../ui";
import type { IncomingRequest } from "./incomingRequests";

export interface IncomingRequestModalProps {
  request: IncomingRequest | null;
  onAnswer: (id: string, accept: boolean) => void;
}

/** Presentational: asks whether a device may send files. Closing it declines. */
export function IncomingRequestModal({ request, onAnswer }: IncomingRequestModalProps) {
  const { t } = useI18n();
  const answer = (accept: boolean) => {
    if (request) onAnswer(request.id, accept);
  };
  return (
    <Modal
      open={request !== null}
      onClose={() => answer(false)}
      title={request ? t("incomingTitle", { from: request.from }) : ""}
      description={
        request
          ? t("incomingBody", { file: request.file, size: formatBytes(request.size) })
          : undefined
      }
      footer={
        <>
          <Button variant="ghost" onClick={() => answer(false)}>
            {t("decline")}
          </Button>
          <Button onClick={() => answer(true)}>{t("accept")}</Button>
        </>
      }
    />
  );
}
