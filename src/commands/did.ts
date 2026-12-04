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

import { keccak_256 } from "@noble/hashes/sha3";
import { Buffer } from "node:buffer";
import bs58 from "bs58";
import { getBytes, hexlify, TypedDataEncoder } from "ethers";
import { AcceptedCurves } from "../types";
import {
  CHAIN_ID_BY_MODEL_DEPLOY,
  DID_ISBE_METHOD_NAME,
  DID_ISBE_VERSION_BYTE,
  ISBE_DIAMOND,
  ISBE_EIP712_DOMAIN_NAME,
  ISBE_EIP712_DOMAIN_VERSION,
} from "../constants";
import { LocalKeySigner, Signer } from "../signer";

/** Network a DID creation proof is made for: its chain id and the diamond. */
export interface ProofNetwork {
  chainId: bigint;
  verifyingContract: string;
}

/**
 * EIP-712 types of the DID creation proof. Must match
 * `_DID_CREATION_PROOF_TYPEHASH` in the DID Registry.
 */
export const DID_CREATION_PROOF_TYPES = {
  DidCreationProof: [
    { name: "publicKey", type: "bytes" },
    { name: "chainId", type: "uint256" },
  ],
};

/**
 * EIP-712 domain of the DID creation proof: name '0x15BE', version '1' and the
 * diamond, WITHOUT chainId. The chain id goes in the message instead, because
 * wallets refuse to sign a domain chainId other than their active network.
 */
export function didCreationDomain(network: ProofNetwork) {
  return {
    name: ISBE_EIP712_DOMAIN_NAME,
    version: ISBE_EIP712_DOMAIN_VERSION,
    verifyingContract: network.verifyingContract,
  };
}

/**
 * Network of a model deploy (uc, uc-pre, uc-dev), with optional overrides for
 * other networks such as a local one.
 */
export function proofNetwork(
  modelDeploy: string,
  overrides: { chainId?: bigint; verifyingContract?: string } = {},
): ProofNetwork {
  const chainId = overrides.chainId ?? CHAIN_ID_BY_MODEL_DEPLOY[modelDeploy];
  if (chainId === undefined) {
    throw new Error(
      `Unknown modelDeploy '${modelDeploy}': use uc, uc-pre or uc-dev, or pass --chain-id`,
    );
  }
  return { chainId, verifyingContract: overrides.verifyingContract ?? ISBE_DIAMOND };
}

/** The unprefixed 64-byte public key (X || Y): the form the DID API sends on-chain. */
function publicKeyXY(signer: Signer): Buffer {
  // Drop the leading 0x04 that marks the uncompressed encoding.
  return Buffer.from(signer.getPublicKey().slice(2), "hex").subarray(1);
}

function serialize({ r, s, v }: { r: Uint8Array; s: Uint8Array; v: number }): string {
  return "0x" + Buffer.concat([r, s, Buffer.from([v])]).toString("hex");
}

/**
 * EIP-712 digest of DidCreationProof(publicKey, chainId) for a network.
 * `publicKey` must be exactly what reaches the contract (the 64-byte X || Y).
 */
export function didCreationProofDigest(
  publicKey: Uint8Array,
  network: ProofNetwork,
): Uint8Array {
  return getBytes(
    TypedDataEncoder.hash(didCreationDomain(network), DID_CREATION_PROOF_TYPES, {
      publicKey: hexlify(publicKey),
      chainId: network.chainId,
    }),
  );
}

/**
 * Builds the proof of possession the DID Registry expects (ISBECORE-593).
 *
 * The registry verifies it in `DidDocumentDetailedInternal._validateProof` as
 * the EIP-712 signature of DidCreationProof(publicKey, chainId) in the domain
 * (name '0x15BE', version '1', the diamond), with the chain id of the
 * contract's network, over the public key
 * exactly as it reaches the contract: the unprefixed 64-byte X || Y that the
 * DID API sends. So a proof only works on the network it was made for, and a
 * signature over any other message is rejected.
 *
 * The signature is deterministic (RFC 6979), so the same key and network
 * always yield the same proof, and therefore the same DID. A different
 * network (chain id or diamond) gives a different DID.
 */
export function proofFromSigner(signer: Signer, network: ProofNetwork): string {
  return serialize(signer.signDigest(didCreationProofDigest(publicKeyXY(signer), network)));
}

/**
 * Proof in the format used before ISBECORE-593: a raw signature over
 * `keccak256(X || Y)`. The registry no longer accepts it. Kept only to show the
 * DID of an identity registered with it (see `keys import`).
 */
export function legacyProofFromSigner(signer: Signer): string {
  return serialize(signer.signDigest(keccak_256(publicKeyXY(signer))));
}

function withKey<T>(privHex: string, curve: AcceptedCurves, fn: (s: Signer) => T): T {
  const signer = LocalKeySigner.fromHex(privHex, curve);
  try {
    return fn(signer);
  } finally {
    signer.destroy();
  }
}

/**
 * Proof from a raw private key.
 *
 * For callers that already hold key bytes. Prefer `proofFromSigner`, which
 * never needs the key in hand.
 */
export function generateProof(
  privHex: string,
  curve: AcceptedCurves,
  network: ProofNetwork,
): string {
  return withKey(privHex, curve, (s) => proofFromSigner(s, network));
}

/** Pre-ISBECORE-593 proof from a raw private key (golden-vector suite). */
export function generateLegacyProof(privHex: string, curve: AcceptedCurves): string {
  return withKey(privHex, curve, legacyProofFromSigner);
}

/**
 * Derives the DID from the proof.
 *
 * Layout checked on-chain: `0x00 || proof[-19:]`, base58-encoded with a
 * multibase `z` prefix. Taking the identifier from the signature is what
 * stops anyone from choosing a vanity DID for a key they control.
 */
export function buildDID(proof: string, modelDeploy: string) {
  const proofBuffer = Buffer.from(proof.replace(/^0x/, ""), "hex");

  const last19 = proofBuffer.subarray(-19);
  const versionByte = Buffer.from([DID_ISBE_VERSION_BYTE]);
  const methodBytes = Buffer.concat([versionByte, last19]);
  const methodSpecificId = `z${bs58.encode(methodBytes)}`;

  return `did:${DID_ISBE_METHOD_NAME}:${modelDeploy}:${methodSpecificId}`;
}
