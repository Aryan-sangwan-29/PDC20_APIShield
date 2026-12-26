import { Router } from "express";
import { requireAuth } from "../middleware/auth.js";
import {
  addMember,
  createApi,
  deleteApi,
  getApiDetail,
  listApis,
  quarantineIp,
  updateApi,
} from "../controllers/apiController.js";

const router = Router();
router.use(requireAuth);
router.get("/", listApis);
router.post("/", createApi);
router.get("/:id", getApiDetail);
router.patch("/:id", updateApi);
router.delete("/:id", deleteApi);
router.post("/:id/members", addMember);
router.post("/:id/block-ip", quarantineIp);
export default router;
