#!/bin/sh
set -eu

bucket="${PAYMATES_DOCUMENT_BUCKET:-paymates-documents}"
secret_name="paymates/local"

awslocal s3 mb "s3://${bucket}" 2>/dev/null || true

if ! awslocal secretsmanager describe-secret --secret-id "${secret_name}" >/dev/null 2>&1; then
  awslocal secretsmanager create-secret \
    --name "${secret_name}" \
    --secret-string '{"example":"localstack-only"}' >/dev/null
fi

echo "LocalStack initialized private document bucket: ${bucket}"
