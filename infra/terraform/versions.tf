terraform {
  required_version = ">= 1.9"

  required_providers {
    kubernetes = {
      source  = "hashicorp/kubernetes"
      version = "~> 3.6"
    }
    helm = {
      source  = "hashicorp/helm"
      version = "~> 3.3"
    }
  }

  # Local state on purpose (single developer, local cluster). It contains the secret values:
  # it is git-ignored, and a shared environment would use an encrypted remote backend instead.
}
