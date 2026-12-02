mock_provider "aws" {}

run "bounded_private_plan" {
  command = plan

  assert {
    condition     = output.review.vpc_cidr == "10.108.0.0/24" && output.review.subnet_cidr == "10.108.0.0/26"
    error_message = "Unexpected network design."
  }

  assert {
    condition     = !output.review.public_subnet && !output.review.public_instance
    error_message = "Public IPs are forbidden."
  }

  assert {
    condition     = output.review.ingress_count == 0 && output.review.egress_count == 0
    error_message = "The example security group must remain closed."
  }

  assert {
    condition     = output.review.instance_type == "t3.micro" && output.review.log_retention == 1
    error_message = "Unexpected instance type or retention."
  }
}

run "reject_larger_instance" {
  command = plan
  variables {
    instance_type = "m7i.48xlarge"
  }
  expect_failures = [var.instance_type]
}

run "reject_other_region" {
  command = plan
  variables {
    region = "sa-east-1"
  }
  expect_failures = [var.region]
}
