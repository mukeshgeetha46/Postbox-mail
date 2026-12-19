const {
  getMail,
  getThread,
  listMail,
  counts,
} = require("../models/queries/mail");
const { saveDraft, queueDraft, undo } = require("../services/mail");

async function list(req, res) {
  res.json(await listMail(req.userId, req.query));
}
async function unreadCounts(req, res) {
  res.json(await counts(req.userId));
}
async function detail(req, res) {
  res.json(await getMail(req.userId, req.params.id));
}
async function thread(req, res) {
  res.json(await getThread(req.userId, req.params.id));
}
async function createDraft(req, res) {
  res.status(201).json(await saveDraft(req.userId, req.body));
}
async function updateDraft(req, res) {
  res.json(await saveDraft(req.userId, req.body, req.params.id));
}
async function send(req, res) {
  const draft = await saveDraft(req.userId, req.body);
  const message = await queueDraft(req.userId, draft.id, req.body.scheduled_at);
  res.status(message.status === "sent" ? 200 : 202).json(message);
}
async function sendDraft(req, res) {
  const message = await queueDraft(
    req.userId,
    req.params.id,
    req.body.scheduled_at,
  );
  res.status(message.status === "sent" ? 200 : 202).json(message);
}
async function undoSend(req, res) {
  res.json(await undo(req.userId, req.params.id));
}
module.exports = {
  list,
  unreadCounts,
  detail,
  thread,
  createDraft,
  updateDraft,
  send,
  sendDraft,
  undoSend,
};
