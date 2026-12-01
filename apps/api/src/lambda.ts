import { handle } from "hono/aws-lambda";
import app from "./app.js";

// Keep Lambda/API Gateway bootstrapping separate from the local Node server so
// both deployments reuse the same Hono application and routes.
export const handler = handle(app);
