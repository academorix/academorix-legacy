variable "project" {
  type = string
}

variable "region" {
  type = string
}

variable "environment" {
  type = string
}

variable "care_files_bucket" {
  description = "The environment's Encore-managed care-files bucket: the ONLY bucket the scanner may read."
  type        = string
}

variable "encore_service_account" {
  description = "Encore's Cloud Run service account email: the ONLY invoker."
  type        = string
}

variable "image" {
  description = "The scanner image in this project's academorix-scan Artifact Registry repository."
  type        = string
}

variable "min_instances" {
  type = number
}

variable "max_instances" {
  type = number
}

variable "cpu" {
  type    = string
  default = "1"
}

variable "memory" {
  type    = string
  default = "3Gi"
}

variable "max_object_bytes" {
  description = "Objects above this are answered unscannable without being read (the 200 MB upload cap)."
  type        = number
  default     = 209715200
}
