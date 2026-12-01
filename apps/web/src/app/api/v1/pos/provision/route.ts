import { NextResponse } from 'next/server';

export async function POST() {
  // Retired in favour of property-owned enrollment keys. Keeping a hard
  // response here prevents the old endpoint's unverified-password flow from
  // remaining an activation back door while old clients are upgraded.
  return NextResponse.json({
    success: false,
    error: 'Legacy POS provisioning is retired. Generate a property enrollment key and activate the terminal from the current LodgeCore Desktop release.',
    code: 'LEGACY_POS_PROVISIONING_RETIRED',
  }, { status: 410 });
}
