import app from "./server.js";
import express from "express";
import path from "node:path";

const port = Number(process.env.PORT || 3000);
if (process.env.NODE_ENV !== "production") {
  const { createServer } = await import("vite");
  const vite = await createServer({ server: { middlewareMode: true }, appType: "spa" });
  app.use(vite.middlewares);
} else {
  app.use(express.static(path.resolve("dist")));
  app.get("*", (_req, res) => res.sendFile(path.resolve("dist/index.html")));
}
app.listen(port, "0.0.0.0", () => console.log(`Vibe2Ship listening on port ${port}`));
