terraform {
  required_providers {
    aws = {
      source = "hashicorp/aws"
    }
  }
}

variable "instance_type" {
  type = string
}

variable "ami_id" {
  type = string
}

resource "aws_vpc" "lab" {
  cidr_block           = "10.108.0.0/24"
  enable_dns_support   = true
  enable_dns_hostnames = true
  tags = {
    Name = "ami108-mock-only"
  }
}

resource "aws_subnet" "private" {
  vpc_id                  = aws_vpc.lab.id
  cidr_block              = "10.108.0.0/26"
  map_public_ip_on_launch = false
}

resource "aws_security_group" "closed" {
  name        = "ami108-mock-only"
  description = "No ingress or egress in the design-only lab"
  vpc_id      = aws_vpc.lab.id
  ingress     = []
  egress      = []
}

resource "aws_instance" "bounded" {
  ami                         = var.ami_id
  instance_type               = var.instance_type
  subnet_id                   = aws_subnet.private.id
  vpc_security_group_ids      = [aws_security_group.closed.id]
  associate_public_ip_address = false
  metadata_options {
    http_tokens = "required"
  }
  root_block_device {
    encrypted             = true
    volume_size           = 8
    volume_type           = "gp3"
    delete_on_termination = true
  }
}

resource "aws_cloudwatch_log_group" "lab" {
  name              = "/ami108/mock-only"
  retention_in_days = 1
}

output "review" {
  value = {
    vpc_cidr        = aws_vpc.lab.cidr_block
    subnet_cidr     = aws_subnet.private.cidr_block
    public_subnet   = aws_subnet.private.map_public_ip_on_launch
    public_instance = aws_instance.bounded.associate_public_ip_address
    ingress_count   = length(aws_security_group.closed.ingress)
    egress_count    = length(aws_security_group.closed.egress)
    instance_type   = aws_instance.bounded.instance_type
    log_retention   = aws_cloudwatch_log_group.lab.retention_in_days
  }
}
