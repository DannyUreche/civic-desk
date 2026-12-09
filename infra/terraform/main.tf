# Deploys CivicDesk into an existing cluster (k3d locally, ADR 0016): namespace, credentials, Helm release.

provider "kubernetes" {
  config_path    = var.kube_config_path
  config_context = var.kube_context
}

provider "helm" {
  kubernetes = {
    config_path    = var.kube_config_path
    config_context = var.kube_context
  }
}

resource "kubernetes_namespace_v1" "civicdesk" {
  metadata {
    name = var.namespace
    labels = {
      "app.kubernetes.io/part-of" = "civicdesk"
      # Reject pods that run as root or ask for privileges.
      "pod-security.kubernetes.io/enforce" = "restricted"
    }
  }
}

# The chart only references this secret by name: credentials never pass through Helm values.
resource "kubernetes_secret_v1" "credentials" {
  metadata {
    name      = "civicdesk-secrets"
    namespace = kubernetes_namespace_v1.civicdesk.metadata[0].name
  }

  data = merge(
    {
      CASE_DB_PASSWORD         = var.case_db_password
      DOCUMENT_DB_PASSWORD     = var.document_db_password
      NOTIFICATION_DB_PASSWORD = var.notification_db_password
      RABBITMQ_USER            = var.rabbitmq_user
      RABBITMQ_PASSWORD        = var.rabbitmq_password
      MINIO_ROOT_USER          = var.minio_root_user
      MINIO_ROOT_PASSWORD      = var.minio_root_password
      PRECHECK_HASH_KEY        = var.precheck_hash_key
    },
    var.anthropic_api_key == "" ? {} : { ANTHROPIC_API_KEY = var.anthropic_api_key },
  )
}

resource "helm_release" "civicdesk" {
  name      = "civicdesk"
  namespace = kubernetes_namespace_v1.civicdesk.metadata[0].name
  chart     = "${path.module}/../helm/civicdesk"

  values = [yamlencode({
    image      = { tag = var.image_tag }
    secretName = kubernetes_secret_v1.credentials.metadata[0].name
    tracing    = { enabled = var.tracing_enabled }
  })]

  # Roll the pods when the credentials change (the Deployments read them only at start-up).
  set = [{
    name  = "podAnnotations.credentialsVersion"
    value = sha256(jsonencode(kubernetes_secret_v1.credentials.data))
  }]

  # Wait until every Deployment is ready (case-service needs a few minutes on a small laptop).
  wait    = true
  timeout = 600
}
