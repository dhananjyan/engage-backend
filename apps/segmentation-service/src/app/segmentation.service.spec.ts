import { evaluateRuleTree } from './segmentation.service';

describe('Segmentation Rule Evaluator', () => {
  const profile = {
    id: 'user-1',
    email: 'test@example.com',
    name: 'Alice',
    attributes: {
      plan: 'premium',
      country: 'US',
      age: 25,
    },
  };

  it('should evaluate simple EQUALS operator correctly', () => {
    const node = { field: 'attributes.plan', operator: 'equals', value: 'premium' };
    expect(evaluateRuleTree(profile, node)).toBe(true);

    const failNode = { field: 'attributes.plan', operator: 'equals', value: 'free' };
    expect(evaluateRuleTree(profile, failNode)).toBe(false);
  });

  it('should evaluate nested logical AND conditions', () => {
    const tree = {
      condition: 'AND',
      rules: [
        { field: 'attributes.plan', operator: 'equals', value: 'premium' },
        { field: 'attributes.country', operator: 'equals', value: 'US' },
      ],
    };
    expect(evaluateRuleTree(profile, tree)).toBe(true);

    const failTree = {
      condition: 'AND',
      rules: [
        { field: 'attributes.plan', operator: 'equals', value: 'premium' },
        { field: 'attributes.country', operator: 'equals', value: 'CA' },
      ],
    };
    expect(evaluateRuleTree(profile, failTree)).toBe(false);
  });

  it('should evaluate logical OR conditions', () => {
    const tree = {
      condition: 'OR',
      rules: [
        { field: 'attributes.country', operator: 'equals', value: 'CA' },
        { field: 'attributes.plan', operator: 'equals', value: 'premium' },
      ],
    };
    expect(evaluateRuleTree(profile, tree)).toBe(true);
  });

  it('should evaluate numeric comparisons', () => {
    const gtNode = { field: 'attributes.age', operator: 'greater_than', value: '20' };
    expect(evaluateRuleTree(profile, gtNode)).toBe(true);

    const ltNode = { field: 'attributes.age', operator: 'less_than', value: '20' };
    expect(evaluateRuleTree(profile, ltNode)).toBe(false);
  });
});
