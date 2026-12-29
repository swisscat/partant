variable "account_id" {
  description = "Cloudflare account ID (an identifier, not a secret)."
  type        = string
  default     = "8ccb17d6bc066ad1962860f718df9d84"
}

variable "state_passphrase" {
  description = "Encrypts the state. Losing it makes the state unreadable."
  type        = string
  sensitive   = true
}
