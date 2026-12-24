#!/usr/bin/env node
/**
 * Opens a KILN handover packet on your own machine.
 *
 *   node kiln-decrypt.mjs <packet.json> <private-key.pem> > venture.json
 *
 * Needs Node 18 or later and nothing else: no packages, no network, no KILN.
 * Keep a copy beside your private key. It must work if KILN no longer exists.
 */
import { createDecipheriv, createHash, createPrivateKey, createPublicKey, diffieHellman, hkdfSync } from "node:crypto";
import { readFileSync } from "node:fs";

function fail(message) {
  console.error(message);
  process.exit(1);
}

const [packetPath, keyPath] = process.argv.slice(2);
if (!packetPath || !keyPath) fail("Usage: node kiln-decrypt.mjs <packet.json> <private-key.pem> > venture.json");

const packet = JSON.parse(readFileSync(packetPath, "utf8"));
const privateKey = createPrivateKey(readFileSync(keyPath, "utf8"));
const algorithm = "x25519-hkdf-sha256+a256gcm";
if (packet.version !== 1 || packet.algorithm !== algorithm) fail("This packet needs a newer version of kiln-decrypt.mjs.");

const fingerprint = createHash("sha256")
  .update(createPublicKey(privateKey).export({ format: "der", type: "spki" }))
  .digest("hex");
if (fingerprint !== packet.recipientKeyFingerprintSha256) {
  fail(`Wrong private key.\n  This packet needs ${packet.recipientKeyFingerprintSha256}\n  You supplied      ${fingerprint}`);
}

const bytes = (value) => Buffer.from(value, "base64");
const secret = diffieHellman({ privateKey, publicKey: createPublicKey(packet.ephemeralPublicKeyPem) });
const key = Buffer.from(hkdfSync("sha256", secret, bytes(packet.salt), Buffer.from("kiln:break-glass:v1"), 32));
const decipher = createDecipheriv("aes-256-gcm", key, bytes(packet.iv));
decipher.setAAD(Buffer.from(`kiln-break-glass\0v1\0${algorithm}\0${fingerprint}\0${packet.generatedAt}`));
decipher.setAuthTag(bytes(packet.authTag));

let opened;
try {
  opened = Buffer.concat([decipher.update(bytes(packet.ciphertext)), decipher.final()]);
} catch {
  fail("The packet is damaged or has been altered. Download it again.");
}
process.stdout.write(`${JSON.stringify(JSON.parse(opened.toString("utf8")), null, 2)}\n`);
