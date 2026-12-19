const { z } = require("zod");
const { HttpError, requireRow } = require("../utils/http");

const maxBytes = 1024 * 1024;
const bannerImage = z
  .string()
  .max(Math.ceil(maxBytes / 3) * 4 + 32)
  .refine(
    (value) => {
      const match =
        /^data:image\/(png|jpeg|webp);base64,([A-Za-z0-9+/]+={0,2})$/.exec(
          value,
        );
      if (!match) return false;
      const bytes = Buffer.from(match[2], "base64");
      if (bytes.length > maxBytes || bytes.toString("base64") !== match[2])
        return false;
      if (match[1] === "png")
        return bytes
          .subarray(0, 8)
          .equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]));
      if (match[1] === "jpeg")
        return bytes.subarray(0, 3).equals(Buffer.from([255, 216, 255]));
      return (
        bytes.toString("ascii", 0, 4) === "RIFF" &&
        bytes.toString("ascii", 8, 12) === "WEBP"
      );
    },
    { message: "Choose a valid PNG, JPEG or WebP image up to 1 MB" },
  );

async function createBanner(db, image) {
  if (!image) return null;
  return requireRow(
    await db.query("INSERT INTO mail_banners(image) VALUES($1) RETURNING id", [
      image,
    ]),
  ).id;
}

async function getBranding(db, userId) {
  return requireRow(
    await db.query(
      `SELECT u.banner_id AS personal_banner_id,c.banner_id AS company_banner_id,c.name AS company_name
    FROM users u LEFT JOIN mailboxes m ON m.id=u.mailbox_id LEFT JOIN companies c ON c.id=m.company_id
    WHERE u.id=$1`,
      [userId],
    ),
  );
}

async function selectBanner(db, userId, requested, existing) {
  if (requested === null) return null;
  if (
    existing !== undefined &&
    (requested === undefined || requested === existing)
  )
    return existing;
  const branding = await getBranding(db, userId);
  if (requested === undefined)
    return branding.company_banner_id || branding.personal_banner_id;
  if (
    requested !== branding.company_banner_id &&
    requested !== branding.personal_banner_id
  )
    throw new HttpError(
      400,
      "This banner is no longer available. Choose a current banner.",
    );
  return requested;
}

async function getBanner(db, id) {
  if (!id) return null;
  return requireRow(
    await db.query("SELECT image FROM mail_banners WHERE id=$1", [id]),
  ).image;
}

module.exports = {
  bannerImage,
  createBanner,
  getBranding,
  selectBanner,
  getBanner,
};
