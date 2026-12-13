'use strict';

const { v4: uuidv4 } = require('uuid');
const { DynamoDBClient } = require('@aws-sdk/client-dynamodb');
const {
  DynamoDBDocumentClient,
  PutCommand,
  GetCommand,
  UpdateCommand,
  QueryCommand,
} = require('@aws-sdk/lib-dynamodb');

const client = new DynamoDBClient({ region: process.env.AWS_REGION || 'us-east-1' });
const ddb = DynamoDBDocumentClient.from(client);

const JOBS_TABLE = process.env.JOBS_TABLE || 'Jobs';

const headers = {
  'Content-Type': 'application/json',
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'Content-Type,Authorization',
  'Access-Control-Allow-Methods': 'GET,POST,PUT,DELETE,OPTIONS',
};

function respond(statusCode, body) {
  return { statusCode, headers, body: JSON.stringify(body) };
}

// Extract authorizer context injected by the Lambda Authorizer
function getAuthContext(event) {
  return event.requestContext?.authorizer || {};
}

// ── GET /jobs ─────────────────────────────────────────────────────────────────
// Lists all active jobs using the StatusIndex GSI
async function listJobs() {
  const result = await ddb.send(new QueryCommand({
    TableName: JOBS_TABLE,
    IndexName: 'StatusIndex',
    KeyConditionExpression: '#s = :active',
    ExpressionAttributeNames: { '#s': 'status' },
    ExpressionAttributeValues: { ':active': 'active' },
  }));
  return respond(200, { jobs: result.Items || [] });
}

// ── GET /jobs/{jobId} ─────────────────────────────────────────────────────────
async function getJob(jobId) {
  const result = await ddb.send(new GetCommand({
    TableName: JOBS_TABLE,
    Key: { jobId },
  }));
  if (!result.Item) {
    return respond(404, { message: 'Job not found.' });
  }
  return respond(200, { job: result.Item });
}

// ── POST /jobs ────────────────────────────────────────────────────────────────
async function createJob(body, role) {
  if (role !== 'admin') {
    return respond(403, { message: 'Forbidden: admin access required.' });
  }

  const { title, description, company, location, deadline, salaryRange, requiredSkills, applicationLink } = body;

  if (!title || !description || !company || !location || !deadline) {
    return respond(400, { message: 'title, description, company, location, and deadline are required.' });
  }

  const now = new Date().toISOString();
  const jobId = uuidv4();

  const item = {
    jobId,
    title: title.trim(),
    description: description.trim(),
    company: company.trim(),
    location: location.trim(),
    deadline,
    salaryRange: salaryRange || '',
    requiredSkills: requiredSkills || '',
    applicationLink: applicationLink || '',
    status: 'active',
    createdAt: now,
    updatedAt: now,
  };

  await ddb.send(new PutCommand({ TableName: JOBS_TABLE, Item: item }));

  return respond(201, { message: 'Job created successfully.', job: item });
}

// ── PUT /jobs/{jobId} ─────────────────────────────────────────────────────────
async function updateJob(jobId, body, role) {
  if (role !== 'admin') {
    return respond(403, { message: 'Forbidden: admin access required.' });
  }

  // Check job exists
  const existing = await ddb.send(new GetCommand({ TableName: JOBS_TABLE, Key: { jobId } }));
  if (!existing.Item) {
    return respond(404, { message: 'Job not found.' });
  }
  if (existing.Item.status === 'archived') {
    return respond(400, { message: 'Cannot update an archived job.' });
  }

  const allowedFields = ['title', 'description', 'company', 'location', 'deadline', 'salaryRange', 'requiredSkills', 'applicationLink'];
  const updates = [];
  const expressionAttributeNames = {};
  const expressionAttributeValues = { ':updatedAt': new Date().toISOString() };

  allowedFields.forEach((field) => {
    if (body[field] !== undefined) {
      updates.push(`#${field} = :${field}`);
      expressionAttributeNames[`#${field}`] = field;
      expressionAttributeValues[`:${field}`] = body[field];
    }
  });

  if (updates.length === 0) {
    return respond(400, { message: 'No valid fields provided to update.' });
  }

  updates.push('updatedAt = :updatedAt');

  const result = await ddb.send(new UpdateCommand({
    TableName: JOBS_TABLE,
    Key: { jobId },
    UpdateExpression: `SET ${updates.join(', ')}`,
    ExpressionAttributeNames: expressionAttributeNames,
    ExpressionAttributeValues: expressionAttributeValues,
    ReturnValues: 'ALL_NEW',
  }));

  return respond(200, { message: 'Job updated successfully.', job: result.Attributes });
}

// ── DELETE /jobs/{jobId} ──────────────────────────────────────────────────────
// Soft-delete: sets status to 'archived' so the job disappears from listings
async function deleteJob(jobId, role) {
  if (role !== 'admin') {
    return respond(403, { message: 'Forbidden: admin access required.' });
  }

  const existing = await ddb.send(new GetCommand({ TableName: JOBS_TABLE, Key: { jobId } }));
  if (!existing.Item) {
    return respond(404, { message: 'Job not found.' });
  }

  await ddb.send(new UpdateCommand({
    TableName: JOBS_TABLE,
    Key: { jobId },
    UpdateExpression: 'SET #s = :archived, updatedAt = :updatedAt',
    ExpressionAttributeNames: { '#s': 'status' },
    ExpressionAttributeValues: {
      ':archived': 'archived',
      ':updatedAt': new Date().toISOString(),
    },
  }));

  return respond(200, { message: 'Job archived successfully.' });
}

// ── Main handler ──────────────────────────────────────────────────────────────
exports.handler = async (event) => {
  if (event.httpMethod === 'OPTIONS') {
    return respond(200, {});
  }

  const method = event.httpMethod;
  const jobId = event.pathParameters?.jobId;
  const { role } = getAuthContext(event);

  let body = {};
  try {
    body = JSON.parse(event.body || '{}');
  } catch {
    return respond(400, { message: 'Invalid JSON body.' });
  }

  // Route: /jobs
  if (!jobId) {
    if (method === 'GET') return listJobs();
    if (method === 'POST') return createJob(body, role);
  }

  // Route: /jobs/{jobId}
  if (jobId) {
    if (method === 'GET') return getJob(jobId);
    if (method === 'PUT') return updateJob(jobId, body, role);
    if (method === 'DELETE') return deleteJob(jobId, role);
  }

  return respond(404, { message: 'Route not found.' });
};
