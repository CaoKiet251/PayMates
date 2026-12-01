import { spawn } from "node:child_process";

const npm = process.platform === "win32" ? "npm.cmd" : "npm";
const processes = [
  spawn(npm, ["run", "dev", "--workspace", "@paymates/api"], { stdio: "inherit", shell: true }),
  spawn(npm, ["run", "dev", "--workspace", "@paymates/web"], { stdio: "inherit", shell: true })
];

const stop = () => processes.forEach((child) => child.kill("SIGTERM"));
process.on("SIGINT", stop);
process.on("SIGTERM", stop);
process.on("exit", stop);

processes.forEach((child) => child.on("exit", (code) => {
  if (code && code !== 0) process.exitCode = code;
}));
