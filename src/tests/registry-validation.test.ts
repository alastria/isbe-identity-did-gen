/**
 * Copyright (c) 2025 Comunidad de Madrid & Alastria
 *
 * Licensed under the Apache License, Version 2.0 (the "License");
 * you may not use this file except in compliance with the License.
 *
 * You may obtain a copy of the License at
 * http://www.apache.org/licenses/LICENSE-2.0
 *
 * Unless required by applicable law or agreed to in writing, software
 * distributed under the License is distributed on an "AS IS" BASIS,
 * WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
 * See the License for the specific language governing permissions and
 * limitations under the License.
 */

/**
 * Reproduces the on-chain acceptance check so a proof that the registry would
 * reject fails here instead of on a reverted transaction.
 *
 * Mirrors `DidDocumentDetailedInternal._validateProof` (isbe-contracts, from
 * ISBECORE-593):
 *
 *   digest    = EIP-712 hash of DidCreationProof(keccak256(_publicKey), block.chainid)
 *               in the domain ('0x15BE', '1', address(this)), without chainId
 *   recovered = ecrecover(digest, _proof)
 *   require(recovered == _getAddress(_publicKey))
 *
 * The digest takes `_publicKey` RAW, while `_getAddress` strips a leading 0x04
 * first. So the proof matches only the form that reaches the contract: the
 * 64-byte X || Y that the DID API sends. See the 65-byte test below.
 *
 * Only secp256k1 is covered: `_recoverSigner` uses `ecrecover`, which on the
 * Case Network is secp256k1. The Bare Network gets the same opcode bound to
 * P-256 via the Besu genesis, and is out of scope here.
 */

import { recoverAddress, TypedDataEncoder, Wallet } from "ethers";
import vectors from "./fixtures/golden-vectors.json";
import {
  buildDID,
  DID_CREATION_PROOF_TYPES,
  generateLegacyProof,
  generateProof,
  proofNetwork,
  type ProofNetwork,
} from "../commands/did";
import { publicKeyToEOA } from "../utils";

type Vector = {
  curve: string;
  privateKey: string;
  publicKey: string;
  eoa: string;
};

const K1 = (vectors as unknown as Vector[]).filter(
  (v) => v.curve === "secp256k1",
);

const PRO = proofNetwork("uc");
const PRE = proofNetwork("uc-pre");
const DEV = proofNetwork("uc-dev");

/** `_splitSignature` in core/signatureVerification.sol. */
function splitSignature(proof: string) {
  const raw = proof.replace(/^0x/, "");
  if (raw.length !== 130) throw new Error("WrongSignatureLength");
  return {
    r: "0x" + raw.slice(0, 64),
    s: "0x" + raw.slice(64, 128),
    v: parseInt(raw.slice(128, 130), 16),
  };
}

/** `_sanitizePublicKey` in DidDocumentDetailedInternal.sol. */
function sanitizePublicKey(publicKey: string): string {
  const raw = publicKey.replace(/^0x/, "");
  if (raw.length === 130) {
    if (!raw.startsWith("04")) throw new Error("InvalidControlBytes");
    return "0x" + raw.slice(2);
  }
  if (raw.length === 128) return "0x" + raw;
  throw new Error("InvalidPubKeyLength");
}

function domainOf(network: ProofNetwork) {
  return { name: "0x15BE", version: "1", verifyingContract: network.verifyingContract };
}

/** `_validateProof` on the given network, returning the recovered signer. */
function recoverOnChain(publicKeyAsSentOnChain: string, proof: string, network: ProofNetwork) {
  const digest = TypedDataEncoder.hash(domainOf(network), DID_CREATION_PROOF_TYPES, {
    publicKey: publicKeyAsSentOnChain,
    chainId: network.chainId,
  });
  return recoverAddress(digest, splitSignature(proof));
}

describe("registry acceptance (_validateProof, ISBECORE-593)", () => {
  it.each(K1.map((v) => [v.privateKey.slice(0, 10), v] as const))(
    "%s: proof is accepted on its network when the public key is sent as 64 bytes",
    async (_label, v) => {
      const publicKey64 = sanitizePublicKey(v.publicKey);
      const proof = generateProof(v.privateKey, "secp256k1", PRO);

      expect(recoverOnChain(publicKey64, proof, PRO)).toBe(await publicKeyToEOA(publicKey64));
      expect(recoverOnChain(publicKey64, proof, PRO)).toBe(v.eoa);
    },
  );

  it.each(K1.map((v) => [v.privateKey.slice(0, 10), v] as const))(
    "%s: proof is what a wallet signs with eth_signTypedData_v4",
    async (_label, v) => {
      const expected = await new Wallet(v.privateKey).signTypedData(
        domainOf(PRE),
        DID_CREATION_PROOF_TYPES,
        { publicKey: sanitizePublicKey(v.publicKey), chainId: PRE.chainId },
      );
      expect(generateProof(v.privateKey, "secp256k1", PRE)).toBe(expected);
    },
  );

  it.each(K1.map((v) => [v.privateKey.slice(0, 10), v] as const))(
    "%s: proof is REJECTED when the public key is sent as 65 bytes",
    (_label, v) => {
      // Guard rail, not a wish: the digest takes the public key raw, so the
      // 0x04 prefix changes it and the recovered address no longer matches.
      const proof = generateProof(v.privateKey, "secp256k1", PRO);
      expect(recoverOnChain(v.publicKey, proof, PRO)).not.toBe(v.eoa);
    },
  );

  it("a proof made for PRE is rejected on PRO, and gives another DID", () => {
    const v = K1[0];
    const publicKey64 = sanitizePublicKey(v.publicKey);
    const proofPre = generateProof(v.privateKey, "secp256k1", PRE);
    const proofPro = generateProof(v.privateKey, "secp256k1", PRO);

    expect(recoverOnChain(publicKey64, proofPre, PRO)).not.toBe(v.eoa);
    expect(buildDID(proofPre, "uc")).not.toBe(buildDID(proofPro, "uc"));
  });

  it("a proof made for another diamond is rejected", () => {
    const v = K1[0];
    const other = proofNetwork("uc", { verifyingContract: "0x" + "11".repeat(20) });
    const proof = generateProof(v.privateKey, "secp256k1", other);
    expect(recoverOnChain(sanitizePublicKey(v.publicKey), proof, PRO)).not.toBe(v.eoa);
  });

  it("DEV and PRE share chain id and diamond, so they get the same proof", () => {
    // Known limitation, documented in CHAIN_ID_BY_MODEL_DEPLOY.
    const v = K1[0];
    expect(generateProof(v.privateKey, "secp256k1", DEV)).toBe(
      generateProof(v.privateKey, "secp256k1", PRE),
    );
  });

  it("a proof in the format used before ISBECORE-593 is rejected", () => {
    const v = K1[0];
    const legacy = generateLegacyProof(v.privateKey, "secp256k1");
    expect(recoverOnChain(sanitizePublicKey(v.publicKey), legacy, PRO)).not.toBe(v.eoa);
  });

  it("a proof from a different key is rejected", () => {
    const [a, b] = K1;
    const proof = generateProof(b.privateKey, "secp256k1", PRO);
    expect(recoverOnChain(sanitizePublicKey(a.publicKey), proof, PRO)).not.toBe(a.eoa);
  });

  it("a tampered proof does not recover the owner", () => {
    const v = K1[0];
    const proof = generateProof(v.privateKey, "secp256k1", PRO);
    const tampered =
      proof.slice(0, -4) + (proof.slice(-4, -2) === "ff" ? "00" : "ff") + proof.slice(-2);
    expect(recoverOnChain(sanitizePublicKey(v.publicKey), tampered, PRO)).not.toBe(v.eoa);
  });

  it("an unknown modelDeploy needs an explicit chain id", () => {
    expect(() => proofNetwork("uc-local")).toThrow(/Unknown modelDeploy/);
    expect(proofNetwork("uc-local", { chainId: 2222n }).chainId).toBe(2222n);
  });

  it("rejects malformed proof lengths the way _splitSignature does", () => {
    expect(() => splitSignature("0x1234")).toThrow("WrongSignatureLength");
  });

  it("rejects public key lengths the way _sanitizePublicKey does", () => {
    expect(() => sanitizePublicKey("0x" + "11".repeat(33))).toThrow(
      "InvalidPubKeyLength",
    );
    expect(() => sanitizePublicKey("0x05" + "11".repeat(64))).toThrow(
      "InvalidControlBytes",
    );
  });
});
