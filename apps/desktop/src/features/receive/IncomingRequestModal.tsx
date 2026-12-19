import { useI18n } from "../../i18n/I18n";
import { formatBytes } from "../../lib/format";
import { Button, Modal } from "../../ui";
import type { IncomingRequest } from "./incomingRequests";

export interface IncomingRequestModalProps {
  request: IncomingRequest | null;
  onAnswer: (id: string, accept: boolean) => void;
}

/**
 * Presentational: asks whether a device may send files. Closing it declines. A request
 * with no file comes from a phone that opened the page and has not picked anything yet.
 */
export function IncomingRequestModal({ request, onAnswer }: IncomingRequestModalProps) {
  const { t } = useI18n();
  const answer = (accept: boolean) => {
    if (request) onAnswer(request.id, accept);
  };
  return (
    <Modal
      open={request !== null}
      onClose={() => answer(false)}
      title={
        !request
          ? ""
          : request.file
            ? t("incomingTitle", { from: request.from })
            : t("connectTitle", { from: request.from })
      }
      description={
        !request
          ? undefined
          : request.file
            ? t("incomingBody", { file: request.file, size: formatBytes(request.size) })
            : t("connectBody")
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
