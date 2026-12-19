import DOMPurify from "dompurify";
export function cleanHtml(html) {
  return DOMPurify.sanitize(html || "", {
    FORBID_TAGS: ["img", "iframe", "style"],
    FORBID_ATTR: ["style"],
  });
}
export const initials = (name) =>
  (name || "?")
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map((word) => word[0]?.toUpperCase())
    .join("");
export function avatarTone(name) {
  const total = Array.from(name || "").reduce(
    (sum, char) => sum + char.charCodeAt(0),
    0,
  );
  return "avatar-tone-" + (total % 4);
}
export function timeLabel(value) {
  const date = new Date(value),
    now = new Date();
  return date.toDateString() === now.toDateString()
    ? date.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })
    : date.toLocaleDateString([], {
        month: "short",
        day: "numeric",
        ...(date.getFullYear() !== now.getFullYear()
          ? { year: "numeric" }
          : {}),
      });
}
export function bytes(size) {
  return size >= 1048576
    ? (size / 1048576).toFixed(1) + " MB"
    : Math.max(1, Math.round(size / 1024)) + " KB";
}
export const draftData = (mail) => ({
  to:
    mail.recipients?.filter((r) => r.type === "to").map((r) => r.address) || [],
  cc:
    mail.recipients?.filter((r) => r.type === "cc").map((r) => r.address) || [],
  bcc:
    mail.recipients?.filter((r) => r.type === "bcc").map((r) => r.address) ||
    [],
  subject: mail.subject,
  body_html: mail.body_html,
  banner_id: mail.banner_id ?? null,
  parent_id: mail.parent_id || undefined,
});
export function replyData(mail, user, type) {
  const reply = type !== "forward";
  const to = reply
    ? [
        mail.sender_address === user.email
          ? mail.recipients.filter((r) => r.type === "to").map((r) => r.address)
          : mail.sender_address,
      ]
        .flat()
        .filter((a) => a !== user.email)
    : [];
  const cc =
    type === "all"
      ? [
          ...new Set(
            mail.recipients
              .filter((r) => r.type !== "bcc")
              .map((r) => r.address),
          ),
        ].filter((a) => a !== user.email && !to.includes(a))
      : [];
  const prefix = reply ? "Re: " : "Fwd: ";
  return {
    parent_id: mail.id,
    to,
    cc,
    bcc: [],
    subject: mail.subject.toLowerCase().startsWith(prefix.toLowerCase())
      ? mail.subject
      : prefix + mail.subject,
    body_html:
      "<p></p>" +
      cleanHtml(user.signature) +
      (type === "forward"
        ? "<blockquote>" + cleanHtml(mail.body_html) + "</blockquote>"
        : ""),
  };
}
