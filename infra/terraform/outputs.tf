output "web_app_url" {
  description = "CivicDesk web app (needs the civicdesk-frontend redirect URI in Keycloak, see the realm file)."
  value       = "http://civicdesk.localhost:8090"
}

output "api_urls" {
  value = {
    case          = "http://case.civicdesk.localhost:8090"
    documents     = "http://documents.civicdesk.localhost:8090"
    notifications = "http://notifications.civicdesk.localhost:8090"
  }
}
