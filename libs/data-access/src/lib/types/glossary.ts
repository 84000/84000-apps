export type GlossaryItem = {
  authorityUuid: string;
  definition?: string | null;
  names: GlossaryNames;
  nameUuid?: string;
};

export type Glossary = GlossaryItem[];

export type GlossaryName = {
  content: string;
  definition?: string | null;
  nameUuid: string;
};

export type GlossaryNames = GlossaryName[];

export type GlossaryItemDTO = {
  authority_uuid: string;
  definition?: string | null;
  names: GlossaryNamesDTO;
  name_uuid: string;
};

export type GlossaryDTO = GlossaryItemDTO[];

export type GlossaryNameDTO = {
  content: string;
  definition?: string | null;
  name_uuid: string;
};

export type GlossaryNamesDTO = GlossaryNameDTO[];

export type GlossaryTermInstance = {
  uuid: string;
  authority: string;
  workUuid: string;
  definition?: string | null;
  termNumber: number;
  names: {
    chinese?: string;
    english?: string;
    pali?: string;
    sanskrit?: string;
    tibetan?: string;
    wylie?: string;
    alternatives?: string;
    /** The names in `sanskrit` that are reconstructed, when asked for. */
    reconstructedSanskrit?: string[];
  };
};

export type GlossaryTermInstances = GlossaryTermInstance[];

export type GlossaryTermInstanceDTO = {
  uuid: string;
  authority_uuid: string;
  work_uuid: string;
  definition?: string;
  /** Absent from a read that does not number entries. */
  term_number?: number;
  names: {
    chinese?: string;
    english?: string;
    pali?: string;
    sanskrit?: string;
    tibetan?: string;
    wylie?: string;
    alternatives?: string;
    /** The names in `sanskrit` that are reconstructed, when asked for. */
    reconstructedSanskrit?: string[];
  };
};

export type GlossaryTermInstancesDTO = {
  work_uuid: string;
  glossary_entries: GlossaryTermInstanceDTO[];
};

export const glossaryNameFromDTO = (dto: GlossaryNameDTO): GlossaryName => {
  return {
    content: dto.content,
    definition: dto.definition,
    nameUuid: dto.name_uuid,
  };
};

export const glossaryNamesFromDTO = (dto?: GlossaryNamesDTO): GlossaryNames => {
  return dto?.map(glossaryNameFromDTO) || [];
};

export const glossaryItemFromDTO = (dto: GlossaryItemDTO): GlossaryItem => {
  return {
    authorityUuid: dto.authority_uuid,
    definition: dto.definition,
    names: glossaryNamesFromDTO(dto.names),
    nameUuid: dto.name_uuid,
  };
};
export const glossaryFromDTO = (dto?: GlossaryDTO): Glossary => {
  return dto?.map(glossaryItemFromDTO) || [];
};

export const glossaryTermInstanceFromDTO = (
  dto: GlossaryTermInstanceDTO,
): GlossaryTermInstance => {
  return {
    uuid: dto.uuid,
    authority: dto.authority_uuid,
    workUuid: dto.work_uuid,
    definition: dto.definition,
    termNumber: dto.term_number ?? 0,
    names: dto.names,
  };
};
