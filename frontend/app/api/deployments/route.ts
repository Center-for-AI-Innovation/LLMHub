import { auth } from '@/app/(auth)/auth';
import { getOauthMapfilePath } from '@/lib/auth/config';
import { resolveClusterUsername } from '@/lib/cluster-username';
import { addUserToDeployment, getUserEppn } from '@/lib/db/queries';
import { auditLog } from '@/lib/security/audit-log';
import { type NextRequest, NextResponse } from 'next/server';

const BACKEND_API_URL = process.env.BACKEND_API_URL || 'http://localhost:8000';

function getDeploymentId(payload: unknown): string | null {
  if (payload && typeof payload === 'object') {
    const directId = (payload as { id?: unknown }).id;
    if (typeof directId === 'string') {
      return directId;
    }

    const nestedId = (payload as { deployment?: { id?: unknown } }).deployment
      ?.id;
    if (typeof nestedId === 'string') {
      return nestedId;
    }
  }

  return null;
}

export async function GET(request: NextRequest) {
  try {
    const session = await auth();
    const sessionUser = session?.user as unknown as
      | { id?: string; email?: string | null }
      | undefined;

    const userId = sessionUser?.id;
    const userEmail = sessionUser?.email ?? undefined;

    if (!userId) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    const url = new URL(request.url);
    const backendUrl = new URL(`${BACKEND_API_URL}/api/models/deployments`);
    backendUrl.searchParams.set('userId', userId);

    const status = url.searchParams.get('status') || undefined;
    if (status) backendUrl.searchParams.set('status', status);

    const headers = new Headers();
    headers.set('X-User-Id', userId);
    if (userEmail) headers.set('X-User-Email', userEmail);

    const response = await fetch(backendUrl.toString(), {
      method: 'GET',
      headers,
    });

    if (!response.ok) {
      const errorText = await response.text().catch(() => '');
      return NextResponse.json(
        {
          error:
            errorText ||
            `Backend API returned ${response.status}: ${response.statusText}`,
        },
        { status: response.status },
      );
    }

    const data = await response.json();
    return NextResponse.json(Array.isArray(data) ? data : []);
  } catch (error) {
    console.error('Error fetching deployments:', error);
    return NextResponse.json([], { status: 200 });
  }
}

export async function POST(request: NextRequest) {
  try {
    const session = await auth();
    const sessionUser = session?.user as unknown as
      | { id?: string; email?: string | null }
      | undefined;

    const userId = sessionUser?.id;
    const userEmail = sessionUser?.email ?? undefined;

    if (!userId) {
      auditLog('warn', 'deployment.launch_denied', { reason: 'no_session' });
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    const body = await request.json();
    const { modelId } = body;

    if (!modelId) {
      return NextResponse.json(
        { error: 'Model ID is required' },
        { status: 400 },
      );
    }

    if (
      body.time == null ||
      body.partition == null ||
      body.resource_type == null
    ) {
      return NextResponse.json(
        { error: 'Time, partition, and resource type are required' },
        { status: 400 },
      );
    }

    const mapfilePath = getOauthMapfilePath();
    const clusterUsername = resolveClusterUsername(
      {
        email: userEmail,
        eppn: mapfilePath ? await getUserEppn(userId) : null,
      },
      mapfilePath,
    );
    if (mapfilePath && !clusterUsername) {
      auditLog('warn', 'deployment.launch_denied', {
        user_id: userId,
        reason: 'no_cluster_mapping',
      });
      return NextResponse.json(
        { error: 'Your identity is not mapped to a cluster account.' },
        { status: 403 },
      );
    }
    const account =
      typeof body.account === 'string' && body.account.trim()
        ? body.account.trim()
        : undefined;

    const response = await fetch(`${BACKEND_API_URL}/api/models/deployments`, {  
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-User-Id': userId,
        ...(userEmail ? { 'X-User-Email': userEmail } : {}),
      },
      body: JSON.stringify({
        ...body,
        modelName: body.modelName || modelId,
        modelId,
        userId,
        hf_model: body.hf_model || modelId,
        time: body.time,
        partition: body.partition,
        resource_type: body.resource_type,
        clusterUsername: clusterUsername ?? undefined,
        account,
      }),
    });

    if (!response.ok) {
      auditLog('warn', 'deployment.launch_rejected', {
        user_id: userId,
        status: response.status,
      });
      const errorData = await response.json().catch(() => ({}));
      return NextResponse.json(
        {
          error:
            errorData.error ||
            errorData.detail ||
            `Failed to launch model: ${response.statusText}`,
        },
        { status: response.status },
      );
    }

    const data = await response.json();
    const deploymentId = getDeploymentId(data);

    if (deploymentId) {
      try {
        await addUserToDeployment({
          deploymentId,
          userId,
          permission: 'owner',
        });
      } catch (error) {
        const errorCode =
          typeof error === 'object' && error !== null && 'code' in error
            ? (error as { code?: string }).code
            : undefined;

        // Ignore duplicates in case the owner row already exists.
        if (errorCode !== '23505') {
          auditLog('error', 'deployment.owner_grant_failed', {
            user_id: userId,
            deployment_id: deploymentId,
          });
          console.error(
            'Error creating authorized users for deployment:',
            error,
          );
          return NextResponse.json(
            { error: 'Failed to create authorized users.' },
            { status: 500 },
          );
        }
      }
    }

    auditLog('info', 'deployment.launch_accepted', {
      user_id: userId,
      deployment_id: deploymentId,
      cluster_user: clusterUsername,
    });
    return NextResponse.json(data);
  } catch (error) {
    console.error('Error launching model:', error);
    return NextResponse.json(
      { error: 'Failed to launch model. Backend service may be unavailable.' },
      { status: 503 },
    );
  }
}
