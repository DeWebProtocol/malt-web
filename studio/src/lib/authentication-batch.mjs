import { CID } from 'multiformats/cid'

export const authenticationBatchProfile = 'malt.authentication-batch/3'
export const authenticationReceiptProfile = 'malt.authentication-receipt/3'
export function writerTransactionID(value) { return String(value?.transactionID || '').trim() }

// These checks classify local product records. Core/WASM validates the full
// candidate materialization and exact digest before receipt use.
export function authenticationBatchShape(batch) {
  if (batch?.profile !== authenticationBatchProfile || !/^[A-Za-z0-9._-]{1,128}$/.test(batch.transaction_id || '') ||
      !Array.isArray(batch.candidates) || !batch.candidates.length || batch.candidates.length > 4096) throw new Error('invalid authentication batch')
  CID.parse(batch.base); CID.parse(batch.root)
  if (batch.candidates.at(-1)?.root !== batch.root) throw new Error('batch does not end at the selected Root')
  return batch
}
export function authenticationReceiptShape(batch, receipt) {
  authenticationBatchShape(batch)
  if (receipt?.profile !== authenticationReceiptProfile || receipt.transaction_id !== batch.transaction_id ||
      receipt.base !== batch.base || receipt.root !== batch.root || typeof receipt.digest !== 'string' ||
      !receipt.digest || typeof receipt.durable_boundary !== 'string' || !receipt.durable_boundary.trim()) throw new Error('invalid authentication receipt')
  return receipt
}
