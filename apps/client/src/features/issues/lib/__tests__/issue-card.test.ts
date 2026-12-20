import { describe, expect, it } from 'vitest';

import { parseIssueCard } from '../issue-card';

describe('parseIssueCard', () => {
  it('reads the key, title, status and assignee the server writes', () => {
    expect(
      parseIssueCard(
        'ENG-42 Ship the invite flow\nStatus: IN_PROGRESS\nAssignee: Maya Chen'
      )
    ).toEqual({
      key: 'ENG-42',
      title: 'Ship the invite flow',
      status: 'IN_PROGRESS',
      assignee: 'Maya Chen',
    });
  });

  it('reads Unassigned as no assignee', () => {
    expect(
      parseIssueCard('ENG-1 First\nStatus: TODO\nAssignee: Unassigned')
        ?.assignee
    ).toBeNull();
  });

  it('keeps line breaks inside a title', () => {
    expect(
      parseIssueCard('ENG-7 Line one\nline two\nStatus: DONE\nAssignee: Ana')
        ?.title
    ).toBe('Line one\nline two');
  });

  it('refuses text that is not a card', () => {
    expect(parseIssueCard('Just a message')).toBeNull();
    expect(
      parseIssueCard('ENG-1 Title\nStatus: OPEN\nAssignee: Ana')
    ).toBeNull();
    expect(
      parseIssueCard('eng-1 Title\nStatus: TODO\nAssignee: Ana')
    ).toBeNull();
    expect(parseIssueCard('')).toBeNull();
  });
});
