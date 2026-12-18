import { Router } from "express";
import { z } from "zod";
import { requireAuth } from "../middleware/auth.js";
import { validate } from "../middleware/validate.js";
import { intakeService } from "../services/intake.js";

const router = Router();
router.use(requireAuth);

const intakeSchema = z.object({
  body: z.object({ description: z.string().min(3).max(4000) }),
});

router.post("/", validate(intakeSchema), async (req, res, next) => {
  try {
    const { body } = req.validated as { body: { description: string } };
    const result = await intakeService.parse(body.description);
    res.json({ result });
  } catch (e) {
    next(e);
  }
});

export default router;