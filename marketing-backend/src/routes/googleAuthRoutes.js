
import express from "express";

import {
  startGoogleAuth,
  googleAuthCallback,
} from "../controllers/googleAuthController.js";

const router = express.Router();

router.get("/start", startGoogleAuth);
router.get("/callback", googleAuthCallback);

export default router;
