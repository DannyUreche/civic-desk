{{/* Common labels (Kubernetes recommended labels). */}}
{{- define "civicdesk.labels" -}}
app.kubernetes.io/part-of: civicdesk
app.kubernetes.io/instance: {{ .Release.Name }}
app.kubernetes.io/version: {{ .Values.image.tag | quote }}
app.kubernetes.io/managed-by: {{ .Release.Service }}
helm.sh/chart: {{ printf "%s-%s" .Chart.Name .Chart.Version }}
{{- end }}

{{/* Selector labels of one component: include "civicdesk.selector" (list . "case-service") */}}
{{- define "civicdesk.selector" -}}
app.kubernetes.io/name: {{ index . 1 }}
app.kubernetes.io/instance: {{ (index . 0).Release.Name }}
{{- end }}

{{/* Image of one component: include "civicdesk.image" (list . "case-service") */}}
{{- define "civicdesk.image" -}}
{{- $root := index . 0 -}}
{{ printf "%s/%s:%s" $root.Values.image.registry (index . 1) $root.Values.image.tag }}
{{- end }}

{{/* Public URL of an ingress host: include "civicdesk.url" (list . .Values.ingress.hosts.frontend) */}}
{{- define "civicdesk.url" -}}
{{- $ingress := (index . 0).Values.ingress -}}
{{- if or (and (eq $ingress.scheme "http") (eq (int $ingress.port) 80)) (and (eq $ingress.scheme "https") (eq (int $ingress.port) 443)) -}}
{{ printf "%s://%s" $ingress.scheme (index . 1) }}
{{- else -}}
{{ printf "%s://%s:%d" $ingress.scheme (index . 1) (int $ingress.port) }}
{{- end -}}
{{- end }}

{{/* An environment variable read from the CivicDesk secret: include "civicdesk.secretEnv" (list . "KEY") */}}
{{- define "civicdesk.secretEnv" -}}
- name: {{ index . 1 }}
  valueFrom:
    secretKeyRef:
      name: {{ (index . 0).Values.secretName }}
      key: {{ index . 1 }}
{{- end }}

{{/* Tracing settings shared by every backend (ADR 0015). */}}
{{- define "civicdesk.tracingEnv" -}}
- name: TRACING_ENABLED
  value: {{ .Values.tracing.enabled | quote }}
- name: OTEL_EXPORTER_OTLP_ENDPOINT
  value: {{ .Values.tracing.otlpEndpoint | quote }}
- name: DEPLOYMENT_ENVIRONMENT
  value: {{ .Values.tracing.environment | quote }}
{{- end }}

{{/* Pod-level hardening shared by every component. */}}
{{- define "civicdesk.podSecurity" -}}
automountServiceAccountToken: false
securityContext:
  runAsNonRoot: true
  seccompProfile:
    type: RuntimeDefault
{{- end }}

{{/* Container-level hardening: no privilege escalation, no Linux capabilities, read-only root file system. */}}
{{- define "civicdesk.containerSecurity" -}}
securityContext:
  allowPrivilegeEscalation: false
  readOnlyRootFilesystem: {{ . }}
  capabilities:
    drop: ["ALL"]
{{- end }}
