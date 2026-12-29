terraform {
  required_version = ">= 1.10"

  required_providers {
    cloudflare = {
      source  = "cloudflare/cloudflare"
      version = "5.30.0"
    }
  }
}

# Reads the token from CLOUDFLARE_API_TOKEN.
provider "cloudflare" {}
