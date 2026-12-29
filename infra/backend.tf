# State lives in an R2 bucket created by hand (see README.md), encrypted by
# OpenTofu before upload. R2 credentials come from AWS_ACCESS_KEY_ID and
# AWS_SECRET_ACCESS_KEY.
terraform {
  backend "s3" {
    bucket       = "partant-tofu-state"
    key          = "infra.tfstate"
    region       = "auto"
    use_lockfile = true

    endpoints = {
      s3 = "https://8ccb17d6bc066ad1962860f718df9d84.r2.cloudflarestorage.com"
    }

    skip_credentials_validation = true
    skip_metadata_api_check     = true
    skip_region_validation      = true
    skip_requesting_account_id  = true
    skip_s3_checksum            = true
    use_path_style              = true
  }

  encryption {
    key_provider "pbkdf2" "main" {
      passphrase = var.state_passphrase
    }

    method "aes_gcm" "main" {
      keys = key_provider.pbkdf2.main
    }

    state {
      method   = method.aes_gcm.main
      enforced = true
    }

    plan {
      method   = method.aes_gcm.main
      enforced = true
    }
  }
}
