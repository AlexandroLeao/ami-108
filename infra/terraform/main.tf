terraform {
  required_version = "= 1.14.3"
  required_providers {
    aws = {
      source  = "hashicorp/aws"
      version = "= 6.25.0"
    }
  }
}

# Deliberately unusable against AWS. This root is a mock-only test harness.
provider "aws" {
  region                      = var.region
  access_key                  = "offline-lab"
  secret_key                  = "offline-lab"
  skip_credentials_validation = true
  skip_requesting_account_id  = true
  skip_metadata_api_check     = true
  endpoints {
    ec2            = "http://127.0.0.1:1"
    cloudwatchlogs = "http://127.0.0.1:1"
    sts            = "http://127.0.0.1:1"
    iam            = "http://127.0.0.1:1"
  }
}

variable "region" {
  type    = string
  default = "us-east-1"
  validation {
    condition     = var.region == "us-east-1"
    error_message = "The mock lab uses only the fictional us-east-1 topology."
  }
}

variable "instance_type" {
  type    = string
  default = "t3.micro"
  validation {
    condition     = var.instance_type == "t3.micro"
    error_message = "Only the bounded mock instance type is permitted."
  }
}

module "alternative" {
  source        = "./modules/alternative"
  instance_type = var.instance_type
  ami_id        = "ami-0123456789abcdef0"
}

output "review" {
  value = module.alternative.review
}
