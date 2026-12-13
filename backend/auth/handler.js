'use strict';

const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const { v4: uuidv4 } = require('uuid');
const { DynamoDBClient } = require('@aws-sdk/client-dynamodb');
const { DynamoDBDocumentClient, PutCommand, QueryCommand } = require('@aws-sdk/lib-dynamodb');

const client = new DynamoDBClient({ region: process.env.AWS_REGION || 'us-east-1' });
const ddb = DynamoDBDocumentClient.from(client);

const USERS_TABLE = process.env.USERS_TABLE || 'Users';
const JWT_SECRET = process.env.JWT_SECRET;
const SALT_ROUNDS = 10;

// CORS headers included on every response so API Gateway CORS + Lambda proxy both work
const headers = {
  'Content-Type': 'application/json',
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'Content-Type,Authorization',
  'Access-Control-Allow-Methods': 'POST,OPTIONS',
};

function respond(statusCode, body) {
  return { statusCode, headers, body: JSON.stringify(body) };
}

// Look up a user by email using the EmailIndex GSI
async function getUserByEmail(email) {
  const result = await ddb.send(new QueryCommand({
    TableName: USERS_TABLE,
    IndexName: 'EmailIndex',
    KeyConditionExpression: 'email = :email',
    ExpressionAttributeValues: { ':email': email },
    Limit: 1,
  }));
  return result.Items && result.Items.length > 0 ? result.Items[0] : null;
}

// ── POST /auth/register ───────────────────────────────────────────────────────
async function register(body) {
  const { email, password, name, role } = body;

  if (!email || !password || !name) {
    return respond(400, { message: 'email, password, and name are required.' });
  }

  // Validate role — only allow admin or trainee; default to trainee
  const userRole = role === 'admin' ? 'admin' : 'trainee';

  // Enforce email uniqueness
  const existing = await getUserByEmail(email);
  if (existing) {
    return respond(409, { message: 'An account with this email already exists.' });
  }

  const userId = uuidv4();
  const passwordHash = await bcrypt.hash(password, SALT_ROUNDS);

  await ddb.send(new PutCommand({
    TableName: USERS_TABLE,
    Item: {
      userId,
      email: email.toLowerCase().trim(),
      passwordHash,
      role: userRole,
      name: name.trim(),
    },
  }));

  const token = jwt.sign({ userId, role: userRole, email }, JWT_SECRET, { expiresIn: '8h' });

  return respond(201, { message: 'Registration successful.', token, role: userRole, name: name.trim() });
}

// ── POST /auth/login ──────────────────────────────────────────────────────────
async function login(body) {
  const { email, password } = body;

  if (!email || !password) {
    return respond(400, { message: 'email and password are required.' });
  }

  const user = await getUserByEmail(email.toLowerCase().trim());
  if (!user) {
    return respond(401, { message: 'Invalid email or password.' });
  }

  const passwordMatch = await bcrypt.compare(password, user.passwordHash);
  if (!passwordMatch) {
    return respond(401, { message: 'Invalid email or password.' });
  }

  const token = jwt.sign(
    { userId: user.userId, role: user.role, email: user.email },
    JWT_SECRET,
    { expiresIn: '8h' }
  );

  return respond(200, {
    message: 'Login successful.',
    token,
    role: user.role,
    name: user.name,
    userId: user.userId,
  });
}

// ── Main handler ──────────────────────────────────────────────────────────────
exports.handler = async (event) => {
  // Handle CORS preflight
  if (event.httpMethod === 'OPTIONS') {
    return respond(200, {});
  }

  let body;
  try {
    body = JSON.parse(event.body || '{}');
  } catch {
    return respond(400, { message: 'Invalid JSON body.' });
  }

  const path = event.path || event.resource || '';

  if (path.endsWith('/register') && event.httpMethod === 'POST') {
    return register(body);
  }

  if (path.endsWith('/login') && event.httpMethod === 'POST') {
    return login(body);
  }

  return respond(404, { message: 'Route not found.' });
};
