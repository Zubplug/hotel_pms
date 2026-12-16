'use client';

import { useState, useEffect } from 'react';
import { Plus, Pencil, Trash2, CheckCircle2, XCircle } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { StaffForm } from '@/components/settings/StaffForm';
import { RolesManagement } from '@/components/settings/RolesManagement';
import { toast } from 'sonner';

export default function TeamSettingsPage() {
  const [staffList, setStaffList] = useState<any[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [isFormOpen, setIsFormOpen] = useState(false);
  const [selectedStaff, setSelectedStaff] = useState<any | null>(null);

  const fetchStaff = async () => {
    setIsLoading(true);
    try {
      const res = await fetch('/api/v1/staff');
      if (!res.ok) throw new Error('Failed to fetch staff');
      const data = await res.json();
      setStaffList(data.data);
    } catch (error) {
      toast.error('Failed to load staff list');
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    fetchStaff();
  }, []);

  const handleEdit = (staff: any) => {
    setSelectedStaff(staff);
    setIsFormOpen(true);
  };

  const handleAddNew = () => {
    setSelectedStaff(null);
    setIsFormOpen(true);
  };

  return (
    <div className="p-8 max-w-7xl mx-auto space-y-6">
      <div className="flex justify-between items-center">
        <div>
          <h1 className="text-3xl font-bold tracking-tight">Team & Roles</h1>
          <p className="text-muted-foreground mt-2">
            Manage employee profiles, roles, and granular permissions.
          </p>
        </div>
      </div>

      <Tabs defaultValue="staff" className="w-full">
        <TabsList className="mb-4">
          <TabsTrigger value="staff">Staff Directory</TabsTrigger>
          <TabsTrigger value="roles">Roles & Permissions</TabsTrigger>
        </TabsList>

        <TabsContent value="staff" className="space-y-4">
          <div className="flex justify-end">
            <Button onClick={handleAddNew}>
              <Plus className="w-4 h-4 mr-2" />
              Add Staff
            </Button>
          </div>
          <Card>
            <CardHeader>
              <CardTitle>Staff Directory</CardTitle>
              <CardDescription>All staff members registered at this property.</CardDescription>
            </CardHeader>
            <CardContent>
              <div className="rounded-md border">
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>Name</TableHead>
                      <TableHead>Position / Role</TableHead>
                      <TableHead>Department</TableHead>
                      <TableHead>POS Access</TableHead>
                      <TableHead>Outlets</TableHead>
                      <TableHead>Status</TableHead>
                      <TableHead className="text-right">Actions</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {isLoading ? (
                      <TableRow>
                        <TableCell colSpan={7} className="text-center py-8">
                          Loading staff...
                        </TableCell>
                      </TableRow>
                    ) : staffList.length === 0 ? (
                      <TableRow>
                        <TableCell colSpan={7} className="text-center py-8 text-muted-foreground">
                          No staff members found.
                        </TableCell>
                      </TableRow>
                    ) : (
                      staffList.map((staff) => (
                        <TableRow key={staff.id}>
                          <TableCell className="font-medium">
                            <div>{staff.firstName} {staff.lastName}</div>
                            {staff.employeeId && (
                              <div className="font-mono text-[11px] text-muted-foreground">{staff.employeeId}</div>
                            )}
                          </TableCell>
                          <TableCell>
                            <div>{staff.position}</div>
                            {staff.assignedRoleName && (
                              <div className="text-[11px] font-medium text-indigo-500">{staff.assignedRoleName}</div>
                            )}
                          </TableCell>
                          <TableCell>{staff.department}</TableCell>
                          <TableCell>
                            {staff.posPinHash ? (
                              <CheckCircle2 className="w-4 h-4 text-green-500" />
                            ) : (
                              <XCircle className="w-4 h-4 text-muted-foreground" />
                            )}
                          </TableCell>
                          <TableCell>
                            {(staff.outletAccess || staff.posOutletAccess)?.length > 0
                              ? (staff.outletAccess || staff.posOutletAccess).map((access: any) => access.outlet.name).join(', ')
                              : '—'}
                          </TableCell>
                          <TableCell>
                            {staff.isActive ? (
                              <span className="inline-flex items-center px-2 py-1 rounded-full text-xs font-medium bg-green-100 text-green-700">
                                Active
                              </span>
                            ) : (
                              <span className="inline-flex items-center px-2 py-1 rounded-full text-xs font-medium bg-red-100 text-red-700">
                                Inactive
                              </span>
                            )}
                          </TableCell>
                          <TableCell className="text-right">
                            <Button variant="ghost" size="sm" onClick={() => handleEdit(staff)}>
                              <Pencil className="w-4 h-4" />
                            </Button>
                          </TableCell>
                        </TableRow>
                      ))
                    )}
                  </TableBody>
                </Table>
              </div>
            </CardContent>
          </Card>
        </TabsContent>

        <TabsContent value="roles">
          <RolesManagement />
        </TabsContent>
      </Tabs>

      {isFormOpen && (
        <StaffForm
          staff={selectedStaff}
          onClose={() => setIsFormOpen(false)}
          onSaved={() => {
            setIsFormOpen(false);
            fetchStaff();
          }}
        />
      )}
    </div>
  );
}
