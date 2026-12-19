import { Download, FileText } from "lucide-react";
import { download, errorMessage } from "../api/http";
import { bytes, cleanHtml } from "../utils/mail";
import { IconButton } from "./Common";

export default function MessageDocument({
  messages,
  messageId,
  onError,
  downloads = false,
}) {
  const current =
    messages.find((message) => message.id === messageId) || messages.at(-1);
  const visible = messages.filter(
    (message) => !message.is_draft || message.id === messageId,
  );

  return (
    <section className="message-document">
      <h1>{current?.subject || "(No subject)"}</h1>
      {visible.map((message) => (
        <article className="document-message" key={message.id}>
          <header className="document-message-header">
            <div className="document-sender">
              <strong>{message.sender_name}</strong>
              <span>&lt;{message.sender_address}&gt;</span>
            </div>
            <time>
              {new Date(message.sent_at || message.created_at).toLocaleString()}
            </time>
            {["to", "cc", "bcc"].map((type) => {
              const addresses = message.recipients.filter(
                (recipient) => recipient.type === type,
              );
              return addresses.length ? (
                <div className="document-recipients" key={type}>
                  <strong>{type.toUpperCase()}:</strong>{" "}
                  {addresses.map((recipient) => recipient.address).join(", ")}
                </div>
              ) : null;
            })}
          </header>
          {message.banner_image && (
            <img
              className="mail-banner"
              src={message.banner_image}
              alt="Sender banner"
            />
          )}
          {message.body_html ? (
            <div
              className="mail-body"
              dangerouslySetInnerHTML={{ __html: cleanHtml(message.body_html) }}
            />
          ) : (
            <div className="mail-body document-plain-text">
              {message.body_text}
            </div>
          )}
          {message.attachments.length > 0 && (
            <div className="document-attachments">
              {message.attachments.map((file) => (
                <div className="document-attachment" key={file.id}>
                  <FileText size={17} aria-hidden="true" />
                  <span>
                    <strong>{file.filename}</strong>{" "}
                    <small>{bytes(file.size)}</small>
                  </span>
                  {downloads && (
                    <IconButton
                      icon={Download}
                      label={"Download " + file.filename}
                      onClick={() =>
                        download(
                          "/attachments/" + file.id,
                          file.filename,
                        ).catch((error) => onError(errorMessage(error)))
                      }
                    />
                  )}
                </div>
              ))}
            </div>
          )}
        </article>
      ))}
    </section>
  );
}
