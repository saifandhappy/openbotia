{{- define "openbotia.name" -}}
{{- default .Chart.Name .Values.nameOverride | trunc 63 | trimSuffix "-" -}}
{{- end -}}

{{- define "openbotia.fullname" -}}
{{- if .Values.fullnameOverride -}}
{{- .Values.fullnameOverride | trunc 63 | trimSuffix "-" -}}
{{- else -}}
{{- $name := include "openbotia.name" . -}}
{{- if contains $name .Release.Name -}}
{{- .Release.Name | trunc 63 | trimSuffix "-" -}}
{{- else -}}
{{- printf "%s-%s" .Release.Name $name | trunc 63 | trimSuffix "-" -}}
{{- end -}}
{{- end -}}
{{- end -}}

{{- define "openbotia.labels" -}}
helm.sh/chart: {{ printf "%s-%s" .Chart.Name .Chart.Version | replace "+" "_" | quote }}
app.kubernetes.io/name: {{ include "openbotia.name" . }}
app.kubernetes.io/instance: {{ .Release.Name }}
app.kubernetes.io/version: {{ .Chart.AppVersion | quote }}
app.kubernetes.io/managed-by: {{ .Release.Service }}
{{- end -}}

{{- define "openbotia.selectorLabels" -}}
app.kubernetes.io/name: {{ include "openbotia.name" . }}
app.kubernetes.io/instance: {{ .Release.Name }}
{{- end -}}

{{- define "openbotia.serviceAccountName" -}}
{{- if .Values.serviceAccount.create -}}
{{- default (include "openbotia.fullname" .) .Values.serviceAccount.name -}}
{{- else -}}
{{- default "default" .Values.serviceAccount.name -}}
{{- end -}}
{{- end -}}

{{- define "openbotia.secretName" -}}
{{- if .Values.secrets.create -}}
{{- include "openbotia.fullname" . -}}
{{- else if .Values.secrets.existingSecret -}}
{{- .Values.secrets.existingSecret -}}
{{- end -}}
{{- end -}}

{{- define "openbotia.image" -}}
{{- $root := .root -}}
{{- $component := .component -}}
{{- $override := .override -}}
{{- $suffix := .suffix -}}
{{- $repository := $root.Values.image.repository -}}
{{- if and $override $override.repository -}}
{{- $repository = $override.repository -}}
{{- else if $suffix -}}
{{- $repository = printf "%s-%s" $repository $suffix -}}
{{- end -}}
{{- $tag := default (default $root.Chart.AppVersion $root.Values.image.tag) $override.tag -}}
{{- if $root.Values.image.registry -}}
{{- printf "%s/%s:%s" $root.Values.image.registry $repository $tag -}}
{{- else -}}
{{- printf "%s:%s" $repository $tag -}}
{{- end -}}
{{- end -}}

{{- define "openbotia.podEnvFrom" -}}
{{- $secretName := include "openbotia.secretName" . -}}
- configMapRef:
    name: {{ include "openbotia.fullname" . }}-config
{{- if $secretName }}
- secretRef:
    name: {{ $secretName }}
{{- end }}
{{- end -}}

{{- define "openbotia.secretEnvFrom" -}}
{{- $secretName := include "openbotia.secretName" . -}}
{{- if $secretName }}
- secretRef:
    name: {{ $secretName }}
{{- end }}
{{- end -}}

{{- define "openbotia.validate" -}}
{{- if and (not .Values.bot.cluster.enabled) (gt (int .Values.bot.replicaCount) 1) -}}
{{- fail "bot.replicaCount must be 1 unless bot.cluster.enabled is true" -}}
{{- end -}}
{{- if and .Values.bot.cluster.enabled (gt (int .Values.bot.cluster.workers) (int .Values.bot.cluster.shards)) -}}
{{- fail "bot.cluster.workers cannot exceed bot.cluster.shards" -}}
{{- end -}}
{{- if and .Values.bot.cluster.enabled (gt (int .Values.bot.cluster.rollout.partition) (int .Values.bot.cluster.workers)) -}}
{{- fail "bot.cluster.rollout.partition cannot exceed bot.cluster.workers" -}}
{{- end -}}
{{- if and .Values.bot.cluster.enabled (ne .Values.bot.service.type "ClusterIP") -}}
{{- fail "bot.service.type must be ClusterIP when bot.cluster.enabled is true" -}}
{{- end -}}
{{- if and .Values.secrets.create .Values.secrets.existingSecret -}}
{{- fail "secrets.create and secrets.existingSecret cannot both be set" -}}
{{- end -}}
{{- if and .Values.database.readReplica.enabled (not .Values.secrets.readReplicaUrl) (not .Values.secrets.existingSecret) -}}
{{- fail "database.readReplica.enabled requires an existing secret or secrets.readReplicaUrl" -}}
{{- end -}}
{{- end -}}
