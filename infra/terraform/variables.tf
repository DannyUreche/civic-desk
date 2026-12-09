variable "kube_config_path" {
  description = "kubeconfig file written by k3d."
  type        = string
  default     = "~/.kube/config"
}

variable "kube_context" {
  description = "kubeconfig context of the target cluster."
  type        = string
  default     = "k3d-civicdesk"
}

variable "namespace" {
  description = "Namespace for the CivicDesk release."
  type        = string
  default     = "civicdesk"
}

variable "image_tag" {
  description = "Tag of the civicdesk/* images imported into the cluster."
  type        = string
  default     = "dev"
}

variable "tracing_enabled" {
  description = "Export spans to the OTLP endpoint (Jaeger in docker compose, ADR 0015)."
  type        = bool
  default     = false
}

# --- Secrets: passed as TF_VAR_* environment variables by scripts/k8s-up.ps1 (read from .env) ---

variable "case_db_password" {
  type      = string
  sensitive = true
}

variable "document_db_password" {
  type      = string
  sensitive = true
}

variable "notification_db_password" {
  type      = string
  sensitive = true
}

variable "rabbitmq_user" {
  type = string
}

variable "rabbitmq_password" {
  type      = string
  sensitive = true
}

variable "minio_root_user" {
  type = string
}

variable "minio_root_password" {
  type      = string
  sensitive = true
}

variable "precheck_hash_key" {
  type      = string
  sensitive = true

  validation {
    condition     = length(var.precheck_hash_key) >= 16
    error_message = "precheck_hash_key must be a long random string (at least 16 characters)."
  }
}

variable "anthropic_api_key" {
  description = "Optional: empty means the local heuristic classifier is used (ADR 0013)."
  type        = string
  default     = ""
  sensitive   = true
}
