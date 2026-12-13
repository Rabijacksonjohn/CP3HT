'use strict';

const { DynamoDBClient } = require('@aws-sdk/client-dynamodb');
const { DynamoDBDocumentClient, PutCommand, QueryCommand } = require('@aws-sdk/lib-dynamodb');

const client = new DynamoDBClient({ region: process.env.AWS_REGION || 'us-east-1' });
const ddb = DynamoDBDocumentClient.from(client);

const APPLICATIONS_TABLE = process.env.APPLICATIONS_TABLE || 'TraineeApplications';

const VALID_STATUSES = ['Interested', 'Applied', 'Rejected'];

const headers = {
  'Content-Type': 'application/json',
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'Content-Type,Authorization',
  'Access-Control-Allow-Methods': 'GET,PUT,OPTIONS',
};

function respond(statusCode, body) {
  return { statusCode, headers, body: JSON.stringify(body) };
}

function getAuthContext(event) {
  return event.requestContext?.authorizer || {};
}

// ── GET /applications ─────────────────────────────────────────────────────────
// Returns all application records for the authenticated trainee
async function listApplications(traineeId) {
  const result = await ddb.send(new QueryCommand({
    TableName: APPLICATIONS_TABLE,
    KeyConditionExpression: 'traineeId = :tid',
    ExpressionAttributeValues: { ':tid': traineeId },
  }));
  return respond(200, { applications: result.Items || [] });
}

// ── PUT /applications/{jobId} ─────────────────────────────────────────────────
// Upserts an application record (create or update status)
// traineeId always comes from the JWT context — never from the request body
async function upsertApplication(traineeId, jobId, body) {
  const { status } = body;

  if (!status) {
    return respond(400, { message: 'status is required.' });
  }

  if (!VALID_STATUSES.includes(status)) {
    return respond(400, {
      message: `Invalid status. Must be one of: ${VALID_STATUSES.join(', ')}.`,
    });
  }

  const item = {
    traineeId,
    jobId,
    status,
    updatedAt: new Date().toISOString(),
  };

  await ddb.send(new PutCommand({ TableName: APPLICATIONS_TABLE, Item: item }));

  return respond(200, { message: 'Application status updated.', application: item });
}

// ── Main handler ──────────────────────────────────────────────────────────────
exports.handler = async (event) => {
  if (event.httpMethod === 'OPTIONS') {
    return respond(200, {});
  }

  const { userId: traineeId } = getAuthContext(event);

  if (!traineeId) {
    return respond(401, { message: 'Unauthorized.' });
  }

  const method = event.httpMethod;
  const jobId = event.pathParameters?.jobId;

  let body = {};
  try {
    body = JSON.parse(event.body || '{}');
  } catch {
    return respond(400, { message: 'Invalid JSON body.' });
  }

  // GET /applications
  if (method === 'GET' && !jobId) {
    return listApplications(traineeId);
  }

  // PUT /applications/{jobId}
  if (method === 'PUT' && jobId) {
    return upsertApplication(traineeId, jobId, body);
  }

  return respond(404, { message: 'Route not found.' });
};
