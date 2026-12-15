export type LicensePlan = 'ENTERPRISE_22' | 'PRO' | 'STANDARD' | 'PRO_SINGLE' | 'PRO_MULTI';

export interface SeededLicenseCatalogEntry {
  id: string;
  keyHash: string;
  keyHint: string;
  plan: LicensePlan;
}

/**
 * Resmi TG POS Lisans Kataloğu (Yalnızca SHA-256 doğrulama özetleri ve maskeli ipucu saklanır;
 * düz metin lisans anahtarları hiçbir kaynak dosyada veya istemci paketinde tutulmaz).
 */
export const OFFICIAL_LICENSE_CATALOG: readonly SeededLicenseCatalogEntry[] = [
  {
    id: 'lic-001',
    keyHash: 'db6206a6f6b8bba889415c2da802b637f404013f462f0cbb59dc3a7c308ab0a0',
    keyHint: 'TGPOS-****-****-****-5715',
    plan: 'ENTERPRISE_22',
  },
  {
    id: 'lic-002',
    keyHash: '7000317b03542196a2b9209d9f4bd80dc864a5778b778853eac85d1ec12d403c',
    keyHint: 'TGPOS-****-****-****-1CF4',
    plan: 'ENTERPRISE_22',
  },
  {
    id: 'lic-003',
    keyHash: '45a1b5dd7b9826507e93d0879065088241f4f2628cd9442c799998db04b8c82f',
    keyHint: 'TGPOS-****-****-****-5EC3',
    plan: 'ENTERPRISE_22',
  },
  {
    id: 'lic-004',
    keyHash: 'f25d54cb62737506849539eb9016faacd6797287d1b775a5a6907f8faee77db8',
    keyHint: 'TGPOS-****-****-****-6E0B',
    plan: 'ENTERPRISE_22',
  },
  {
    id: 'lic-005',
    keyHash: 'f0823ab71a23fd6c9627470d4f94ee1ae1c94b5dc8d48a4e83f81297600cb85a',
    keyHint: 'TGPOS-****-****-****-7151',
    plan: 'ENTERPRISE_22',
  },
  {
    id: 'lic-006',
    keyHash: '9712ce7bccf7a8b2b245dc771a51609ea549b7ffce86aa9ad19751c0ee6c4285',
    keyHint: 'TGPOS-****-****-****-434F',
    plan: 'ENTERPRISE_22',
  },
  {
    id: 'lic-007',
    keyHash: '239c5b34eb8cfabfeb3ef675afbd789c30dd83b04c03e771e4f7412a75a17494',
    keyHint: 'TGPOS-****-****-****-3D99',
    plan: 'ENTERPRISE_22',
  },
  {
    id: 'lic-008',
    keyHash: '70c10c073c25e1f56aa09f164cd4484044732f688aad6104ec2b7df631706470',
    keyHint: 'TGPOS-****-****-****-E0C1',
    plan: 'ENTERPRISE_22',
  },
  {
    id: 'lic-009',
    keyHash: 'e069687775ddb07df93ad6e92d6f3fd31da25c31888d9e8667b23f8b4230dbf7',
    keyHint: 'TGPOS-****-****-****-B4DB',
    plan: 'ENTERPRISE_22',
  },
  {
    id: 'lic-010',
    keyHash: '4aaaf7604eb7c375a1d4d6fb6c86379da0cb8ec11a44cea6e6b75ce16172f2ad',
    keyHint: 'TGPOS-****-****-****-BA10',
    plan: 'ENTERPRISE_22',
  },
  {
    id: 'lic-011',
    keyHash: '865f1662d711969a9a0c790d209787ef278562758151734918866ca1558185a9',
    keyHint: 'TGPOS-****-****-****-D814',
    plan: 'PRO',
  },
  {
    id: 'lic-012',
    keyHash: '55a49c4be24766b6f881952a1583cdb41cb3bab1a6f1804cd16588029c74ac6d',
    keyHint: 'TGPOS-****-****-****-ADEA',
    plan: 'PRO',
  },
  {
    id: 'lic-013',
    keyHash: '8887efbb76f39d67661bac2e66e7def9af5782840b8640fb05d1f2a264bb946d',
    keyHint: 'TGPOS-****-****-****-CA0B',
    plan: 'PRO',
  },
  {
    id: 'lic-014',
    keyHash: '2420f16c1cfb9268851c6acccf9942228561d75fcf93d56059a2ac6a9b89e7c0',
    keyHint: 'TGPOS-****-****-****-9063',
    plan: 'PRO',
  },
  {
    id: 'lic-015',
    keyHash: 'a838276346389e78034094978c8df46306accb058b20bbc7de194d067f19a80d',
    keyHint: 'TGPOS-****-****-****-E9AF',
    plan: 'PRO',
  },
  {
    id: 'lic-016',
    keyHash: '3e30ea1197a3eaace024201ee68428f80c46f3b5492a1f4027ff01edb0f2d580',
    keyHint: 'TGPOS-****-****-****-67F8',
    plan: 'PRO',
  },
  {
    id: 'lic-017',
    keyHash: 'ac52463f9165f32a192f389b933e052bfaad9c7c4268c3c21560ab962b1a6493',
    keyHint: 'TGPOS-****-****-****-159E',
    plan: 'PRO',
  },
  {
    id: 'lic-018',
    keyHash: '50d9638bb30d8ba64970ebc3f90da620ceb60b829700bf4dfbf600be107c3c67',
    keyHint: 'TGPOS-****-****-****-BD1B',
    plan: 'PRO',
  },
  {
    id: 'lic-019',
    keyHash: '1d4baa8b61f7762371502e9725d833db3d178451442850ef467b3ff73f4df216',
    keyHint: 'TGPOS-****-****-****-FC76',
    plan: 'PRO',
  },
  {
    id: 'lic-020',
    keyHash: 'f701714723788b2eb787e673b2fad09268c71c538286745e8909f95177c34834',
    keyHint: 'TGPOS-****-****-****-4379',
    plan: 'PRO',
  },
  {
    id: 'lic-021',
    keyHash: '7023195a60ed3ac2200795fd1bbe510fc95e10216dd28604ad07a573a53fcaf7',
    keyHint: 'TGPOS-****-****-****-4049',
    plan: 'STANDARD',
  },
  {
    id: 'lic-022',
    keyHash: '076e6197ce253271d9e5b53843ba6a6a0e162f53fc5c4526e93e0eb69b86dc45',
    keyHint: 'TGPOS-****-****-****-36B9',
    plan: 'STANDARD',
  },
  {
    id: 'lic-023',
    keyHash: '558ae7501c28fe8a0b25fa2bc38f8cf3f85c86d3735225cd4f5fb72c278d15ff',
    keyHint: 'TGPOS-****-****-****-A2AA',
    plan: 'STANDARD',
  },
  {
    id: 'lic-024',
    keyHash: 'd5a8efc675d8ea8653dbd669d0b1d4a632106bd91b9b72ee1c52555b6dac432f',
    keyHint: 'TGPOS-****-****-****-4AF0',
    plan: 'STANDARD',
  },
  {
    id: 'lic-025',
    keyHash: 'f1da18a68645b3079b26df24628f55e5212d7f144fe63f145c998658e02e6f03',
    keyHint: 'TGPOS-****-****-****-1C58',
    plan: 'STANDARD',
  },
];
