import { Router } from "express";
import { proxyGateway } from "../controllers/gatewayController.js";

const router = Router();
router.all("/:apiId/*", proxyGateway);
router.all("/:apiId", proxyGateway);
export default router;
