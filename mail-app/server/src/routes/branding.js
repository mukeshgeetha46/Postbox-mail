const express = require("express");
const { z } = require("zod");
const { pool, transaction } = require("../config/db");
const { route, validate, requireRow } = require("../utils/http");
const { uuid } = require("../utils/content");
const {
  bannerImage,
  createBanner,
  getBranding,
  getBanner,
} = require("../services/banners");
const router = express.Router();

router.get(
  "/",
  validate(z.object({ draft_id: uuid.optional() }), "query"),
  route(async (req, res) => {
    const branding = await getBranding(pool, req.userId);
    const [company_image, personal_image] = await Promise.all([
      getBanner(pool, branding.company_banner_id),
      getBanner(pool, branding.personal_banner_id),
    ]);
    let saved_banner = null;
    if (req.query.draft_id) {
      const draft = requireRow(
        await pool.query(
          "SELECT e.banner_id FROM emails e JOIN user_emails m ON m.email_id=e.id WHERE e.id=$1 AND e.sender_id=$2 AND m.user_id=$2 AND e.status IN ('draft','failed')",
          [req.query.draft_id, req.userId],
        ),
      );
      if (
        draft.banner_id &&
        ![branding.company_banner_id, branding.personal_banner_id].includes(
          draft.banner_id,
        )
      ) {
        saved_banner = {
          id: draft.banner_id,
          image: await getBanner(pool, draft.banner_id),
        };
      }
    }
    res.json({ ...branding, company_image, personal_image, saved_banner });
  }),
);

router.put(
  "/personal",
  validate(z.object({ image: bannerImage.nullable() })),
  route(async (req, res) => {
    const bannerId = await transaction(async (db) => {
      const id = await createBanner(db, req.body.image);
      await db.query("UPDATE users SET banner_id=$2 WHERE id=$1", [
        req.userId,
        id,
      ]);
      return id;
    });
    res.json({ personal_banner_id: bannerId, personal_image: req.body.image });
  }),
);

module.exports = router;
