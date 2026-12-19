const sanitize = require("sanitize-html");
const { z } = require("zod");
const email = z
  .string()
  .trim()
  .email()
  .max(254)
  .transform((value) => value.toLowerCase());
const uuid = z.string().uuid();
const cleanHtml = (html) =>
  sanitize(html || "", {
    allowedTags: [...sanitize.defaults.allowedTags, "img", "u", "s"],
    allowedAttributes: {
      a: ["href", "title"],
      img: ["src", "alt", "width", "height"],
    },
    allowedSchemes: ["http", "https", "mailto"],
    allowProtocolRelative: false,
    exclusiveFilter: (frame) => frame.tag === "img",
  });
const plainText = (html) =>
  sanitize(html || "", { allowedTags: [], allowedAttributes: {} })
    .replace(/&nbsp;/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">");
module.exports = { email, uuid, cleanHtml, plainText };
