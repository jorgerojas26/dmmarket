import { spawnSync } from "node:child_process";
import { existsSync } from "node:fs";
import os from "node:os";
import path from "node:path";

export function caddyStorage(platform = process.platform, home = os.homedir(), env = process.env) {
  if (platform === "win32")
    return path.win32.join(env.LOCALAPPDATA || path.win32.join(home, "AppData", "Local"), "DMMarket", "dev-caddy");
  if (platform === "darwin") return path.join(home, "Library", "Application Support", "DMMarket", "dev-caddy");
  return path.join(env.XDG_DATA_HOME || path.join(home, ".local", "share"), "dmmarket", "dev-caddy");
}

export function rootCertificate(storage = caddyStorage()) {
  return path.join(storage, "pki/authorities/local/root.crt");
}

export function trusted(certificate) {
  if (process.platform !== "darwin") return null;
  return spawnSync("security", ["verify-cert", "-c", certificate, "-p", "ssl"], { stdio: "ignore" }).status === 0;
}

export function trustState(certificate) {
  if (!existsSync(certificate)) return "missing";
  const state = trusted(certificate);
  if (state === null) return "unknown";
  return state ? "trusted" : "untrusted";
}

export function trust(certificate) {
  if (process.platform !== "darwin") {
    console.error(`Añade esta autoridad a los certificados de confianza del sistema: ${certificate}`);
    return false;
  }
  const keychain = path.join(os.homedir(), "Library/Keychains/login.keychain-db");
  const added = spawnSync("security", ["add-trusted-cert", "-r", "trustRoot", "-k", keychain, certificate], {
    stdio: "inherit",
  });
  if (added.status === 0 && trusted(certificate) === true) return true;
  console.error(
    `No se pudo confiar la autoridad en tu llavero. Ejecuta:\n  sudo security add-trusted-cert -d -r trustRoot -k /Library/Keychains/System.keychain "${certificate}"`,
  );
  return false;
}
