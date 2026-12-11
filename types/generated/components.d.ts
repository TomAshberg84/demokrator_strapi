import type { Schema, Struct } from '@strapi/strapi';

export interface LegalAbschnitt extends Struct.ComponentSchema {
  collectionName: 'components_legal_abschnitte';
  info: {
    description: 'Ein Abschnitt der Datenschutzerkl\u00E4rung. Der Anker ist die Sprungmarke (#anker) \u2013 bestehende nicht \u00E4ndern, Links zeigen darauf.';
    displayName: 'Abschnitt';
  };
  attributes: {
    anker: Schema.Attribute.String & Schema.Attribute.Required;
    inhalt: Schema.Attribute.Blocks;
    titel: Schema.Attribute.String & Schema.Attribute.Required;
  };
}

declare module '@strapi/strapi' {
  export namespace Public {
    export interface ComponentSchemas {
      'legal.abschnitt': LegalAbschnitt;
    }
  }
}
