import assert from 'node:assert/strict';
import test from 'node:test';
import { getAssessmentTemplate, resolveAssessmentCategory } from './therapist-assessments';

test('resolveAssessmentCategory matches each treatment category accurately', () => {
  assert.equal(resolveAssessmentCategory('Nails', null, 'Gel Manicure'), 'NAIL');
  assert.equal(resolveAssessmentCategory('Barbershop', null, 'Skin Fade'), 'HAIR_BARBER');
  assert.equal(resolveAssessmentCategory('Skincare', null, 'Hydrating Facial'), 'FACIAL_SKINCARE');
  assert.equal(resolveAssessmentCategory('Bodywork', null, 'Deep Tissue Massage'), 'MASSAGE_BODY');
  assert.equal(resolveAssessmentCategory('Beauty', null, 'Brow Lamination'), 'BEAUTY');
  assert.equal(resolveAssessmentCategory('Wellness', null, 'Sound Bath'), 'OTHER');
});

test('category assessment templates never mix unrelated fields', () => {
  const nail = getAssessmentTemplate('Nails', null, 'Pedicure');
  const massage = getAssessmentTemplate('Massage', null, 'Swedish');
  assert.equal(nail.fields.some((f) => f.key === 'pressure'), false);
  assert.equal(nail.fields.some((f) => f.key === 'cuticleHealth'), true);
  assert.equal(massage.fields.some((f) => f.key === 'cuticleHealth'), false);
  assert.equal(massage.fields.some((f) => f.key === 'pressure'), true);
});
