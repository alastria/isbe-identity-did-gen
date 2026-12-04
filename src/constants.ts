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

export const DID_ISBE_VERSION_BYTE = 0x00;
export const DID_ISBE_METHOD_NAME = "isbe";

/**
 * Version reported by `did-gen --version`.
 *
 * Kept here rather than imported from package.json so the compiled output
 * stays inside `dist/` instead of being nested under `dist/src/`. A test
 * asserts the two never drift apart.
 */
export const CLI_VERSION = "3.1.0";

/**
 * Address of the ISBE governance diamond that hosts the DID Registry. It is the
 * same on every network, and it is the `verifyingContract` of the EIP-712
 * domain the DID creation proof is signed for (ISBECORE-593).
 */
export const ISBE_DIAMOND = "0x00000000000000000000000000000000000015BE";

/** EIP-712 domain name and version of the ISBE diamond (same as the TSR). */
export const ISBE_EIP712_DOMAIN_NAME = "0x15BE";
export const ISBE_EIP712_DOMAIN_VERSION = "1";

/**
 * Chain id of each environment, keyed by model deploy. DEV and PRE share chain
 * id and diamond, so a proof made for one of them is also valid on the other.
 */
export const CHAIN_ID_BY_MODEL_DEPLOY: Readonly<Record<string, bigint>> = {
  uc: 33073n,
  "uc-pre": 11073n,
  "uc-dev": 11073n,
};
