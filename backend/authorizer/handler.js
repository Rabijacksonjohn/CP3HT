'use strict';

const jwt = require('jsonwebtoken');

const JWT_SECRET = process.env.JWT_SECRET;

/**
 * Build an IAM policy document granting or denying access to all API Gateway
 * resources under this stage.  We use a wildcard ARN so that one cached policy
 * covers every route.
 */
function buildPolicy(principalId, effect, resource, context = {}) {
  // Generalise the resource ARN to cover all methods and paths in the same stage
  // e.g. arn:aws:execute-api:us-east-1:123456789:abc123/dev/POST/jobs
  //   → arn:aws:execute-api:us-east-1:123456789:abc123/dev/*/*
  const arnParts = resource.split(':');
  const regionAndRest = arnParts.slice(5).join(':'); // everything after "arn:aws:execute-api:"
  const apiParts = regionAndRest.split('/');
  const wildcardArn = `arn:aws:execute-api:${arnParts[3]}:${arnParts[4]}:${apiParts[0]}/${apiParts[1]}/*/*`;

  return {
    principalId,
    policyDocument: {
      Version: '2012-10-17',
      Statement: [
        {
          Action: 'execute-api:Invoke',
          Effect: effect,
          Resource: wildcardArn,
        },
      ],
    },
    // These values are available to downstream Lambdas via
    // event.requestContext.authorizer.<key>
    context,
  };
}

/**
 * Lambda Authorizer (TOKEN type).
 *
 * API Gateway passes:
 *   event.authorizationToken  → "Bearer <jwt>"
 *   event.methodArn           → ARN of the method being invoked
 */
exports.handler = async (event) => {
  const authHeader = event.authorizationToken || '';

  if (!authHeader.startsWith('Bearer ')) {
    // API Gateway treats an Unauthorized throw as a 401
    throw new Error('Unauthorized');
  }

  const token = authHeader.slice(7).trim();

  if (!token) {
    throw new Error('Unauthorized');
  }

  let decoded;
  try {
    decoded = jwt.verify(token, JWT_SECRET);
  } catch (err) {
    // Expired or invalid token → 403 Forbidden (API Gateway default for Deny)
    return buildPolicy('user', 'Deny', event.methodArn);
  }

  // Token is valid — allow and pass userId + role downstream
  return buildPolicy(decoded.userId, 'Allow', event.methodArn, {
    userId: decoded.userId,
    role: decoded.role,
    email: decoded.email,
  });
};
