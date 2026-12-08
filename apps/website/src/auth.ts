import NextAuth from "next-auth";
import Credentials from "next-auth/providers/credentials";
import bcrypt from "bcryptjs";
import prisma from "@hotel-pms/db";
import { authConfig } from "@/auth.config";

export const { handlers, auth, signIn, signOut } = NextAuth({ ...authConfig,
  providers: [Credentials({
    credentials: { email: {}, password: {} },
    async authorize(credentials) {
      const email = String(credentials?.email || "").trim().toLowerCase();
      const password = String(credentials?.password || "");
      if (!email || !password) return null;
      
      const user = await prisma.user.findUnique({ where: { email } });
      if (!user || !user.emailVerifiedAt || (user.lockedUntil && user.lockedUntil > new Date())) return null;
      if (!(await bcrypt.compare(password, user.passwordHash))) return null;
      // HQ Administrators are not allowed to log in via the Customer Portal.
      if (user.isLodgeCoreAdmin) {
        return null; // Block login
      }
      
      const staff = user.staffId ? await prisma.staff.findUnique({ where: { id: user.staffId }, select: { organizationId: true, firstName: true, lastName: true } }) : null;
      const membership = await prisma.organizationMembership.findUnique({ where: { userId: user.id } });
      // Customer-portal access is deliberately separate from operational staff
      // access. A staff record or an organization link alone must never grant
      // access to the customer portal.
      if (!membership || membership.status !== 'ACTIVE') return null;

      const organization = await prisma.organization.findUnique({
        where: { id: membership.organizationId },
        select: { portalOwnerUserId: true },
      });
      const acceptedCustomerInvitation = await prisma.customerInvitation.findFirst({
        where: { userId: user.id, organizationId: membership.organizationId, acceptedAt: { not: null } },
        select: { id: true },
      });
      const portalRole = ['OWNER', 'ADMIN', 'SUPER_ADMIN', 'PORTAL_ADMIN', 'PORTAL_USER', 'CUSTOMER'];
      const portalEligible =
        portalRole.includes(membership.role) ||
        organization?.portalOwnerUserId === user.id ||
        Boolean(acceptedCustomerInvitation);

      if (!portalEligible) return null;

      const organizationId = membership.organizationId;
      
      const displayName = staff ? `${staff.firstName} ${staff.lastName}`.trim() : `${user.firstName || ''} ${user.middleName || ''} ${user.lastName || ''}`.trim();
      return { id: user.id, email: user.email, name: displayName || user.email, organizationId, isLodgeCoreAdmin: false, isSuperAdmin: false };
    },
  })],
});
